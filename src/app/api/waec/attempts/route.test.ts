import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { loadWaecPaper } from "@/lib/waec";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  hasActiveSubscription: vi.fn(),
  getWaecSession: vi.fn(),
}));

const rateLimitMocks = vi.hoisted(() => ({
  isBlocked: vi.fn(),
  recordHit: vi.fn(),
  clientIp: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: mocks.getCurrentUser,
}));

vi.mock("@/lib/subscription", () => ({
  hasActiveSubscription: mocks.hasActiveSubscription,
}));

vi.mock("@/lib/waecSession", () => ({
  getWaecSession: mocks.getWaecSession,
  waecSessionKey: (subject: string, year: number) => `waec:${subject}:${year}`,
  WAEC_FREE_ANSWERS: 10,
}));

/** The limiter itself is tested in rateLimit.test.ts; here it is
 * mocked so the scoring tests run without the database, and two
 * tests prove the route actually consults it. */
vi.mock("@/lib/rateLimit", () => ({
  WAEC_SCORING_USER_RULE: { max: 30, windowMs: 60 * 60 * 1000, blockMs: 60 * 60 * 1000 },
  WAEC_SCORING_IP_RULE: { max: 120, windowMs: 60 * 60 * 1000, blockMs: 60 * 60 * 1000 },
  waecScoringUserKey: (userId: string) => `waec-scoring:user:${userId}`,
  waecScoringIpKey: (ip: string) => `waec-scoring:ip:${ip}`,
  clientIp: rateLimitMocks.clientIp,
  isBlocked: rateLimitMocks.isBlocked,
  recordHit: rateLimitMocks.recordHit,
  retryAfterMessage: (seconds: number) =>
    `Try again in ${Math.max(1, Math.ceil(seconds / 60))} minute(s).`,
}));

// The pinned test for each paper, in paper order by default —
// the tests below replace the pin when they need a shuffled one.
let mathsPin: { questionIds: string[] };
let physicsPin: { questionIds: string[] };

beforeEach(async () => {
  mocks.getCurrentUser.mockReset();
  mocks.hasActiveSubscription.mockReset();
  mocks.getWaecSession.mockReset();
  rateLimitMocks.isBlocked.mockClear();
  rateLimitMocks.recordHit.mockClear();
  rateLimitMocks.clientIp.mockClear();
  mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
  mocks.hasActiveSubscription.mockResolvedValue(true);
  rateLimitMocks.isBlocked.mockResolvedValue({ blocked: false, retryAfterSeconds: 0 });
  rateLimitMocks.recordHit.mockResolvedValue({ blocked: false, retryAfterSeconds: 0 });
  rateLimitMocks.clientIp.mockReturnValue("1.2.3.4");
  const maths = (await loadWaecPaper("mathematics", 2024))!;
  const physics = (await loadWaecPaper("physics", 2024))!;
  mathsPin = { questionIds: maths.questions.map((q) => q.id) };
  physicsPin = { questionIds: physics.questions.map((q) => q.id) };
  mocks.getWaecSession.mockImplementation(async (_userId: string, key: string) => {
    if (key === "waec:mathematics:2024") return mathsPin;
    if (key === "waec:physics:2024") return physicsPin;
    return null;
  });
});

function postRequest(body: unknown): Request {
  return new Request("http://localhost/api/waec/attempts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/**
 * A real submission from the actual WAEC Mathematics 2024 paper:
 * the ids and correct letters come from the bank file itself, so
 * this is the route end to end — ids in, server-computed score out.
 */
async function allCorrectBody(): Promise<{
  subject: string;
  year: number;
  answers: { id: string; chosen: string | null }[];
}> {
  const paper = (await loadWaecPaper("mathematics", 2024))!;
  return {
    subject: "mathematics",
    year: 2024,
    answers: paper.questions.map((q) => ({ id: q.id, chosen: q.correct as string | null })),
  };
}

describe("POST /api/waec/attempts", () => {
  it("scores an all-correct paper 50/50 and returns the full review with solutions", async () => {
    const res = await POST(postRequest(await allCorrectBody()));
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      ok: boolean;
      result: { correct: number; total: number; percent: number };
      review: { id: string; chosen: string; correct: string; solution: string }[];
      limitedToFree?: boolean;
    };
    expect(data.ok).toBe(true);
    expect(data.result).toEqual({ correct: 50, total: 50, percent: 100 });
    expect(data.review).toHaveLength(50);
    expect(data.limitedToFree).toBeUndefined();
    expect(data.review[0]).toMatchObject({
      id: "waec-mat-2024-001",
      chosen: "C",
      correct: "C",
    });
    expect(data.review[0].solution.length).toBeGreaterThan(0);
    // The review carries the diagram image for a diagram question.
    expect(data.review.find((r) => r.id === "waec-mat-2024-021")).toMatchObject({
      image: "/images/waec/mathematics/2024/waec-2024-mat-obj-21.jpeg",
    });
  });

  it("scores the adopted Physics paper 49/49: answers present, solutions mostly absent", async () => {
    const paper = (await loadWaecPaper("physics", 2024))!;
    const res = await POST(
      postRequest({
        subject: "physics",
        year: 2024,
        answers: paper.questions.map((q) => ({ id: q.id, chosen: q.correct })),
      }),
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      ok: boolean;
      result: { correct: number; total: number; percent: number };
      review: { id: string; chosen: string; correct: string; solution: string }[];
    };
    expect(data.ok).toBe(true);
    expect(data.result).toEqual({ correct: 49, total: 49, percent: 100 });
    expect(data.review).toHaveLength(49);
    // No solution on most questions — but the correct answer is always there.
    expect(data.review[0].solution).toBe("");
    expect(data.review[0]).toMatchObject({ chosen: data.review[0].correct });
    // The three questions fixed with written solutions carry them.
    const solved = data.review.find((r) => r.id === "waec-phy-2024-011")!;
    expect(solved.solution.length).toBeGreaterThan(0);
  });

  it("counts unanswered questions wrong and scores a partial paper", async () => {
    const body = await allCorrectBody();
    body.answers[0] = { ...body.answers[0], chosen: "A" };
    body.answers[1] = { ...body.answers[1], chosen: null };
    const res = await POST(postRequest(body));
    expect(res.status).toBe(200);
    const data = (await res.json()) as { result: { correct: number; total: number; percent: number } };
    expect(data.result).toEqual({ correct: 48, total: 50, percent: 96 });
  });

  it("scores a non-subscriber on the first 10 ANSWERED in pin order only, out of 10", async () => {
    mocks.hasActiveSubscription.mockResolvedValue(false);
    const res = await POST(postRequest(await allCorrectBody()));
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      ok: boolean;
      result: { correct: number; total: number; percent: number };
      review: { id: string; chosen: string; correct: string; displayNumber: number }[];
      limitedToFree?: boolean;
    };
    expect(data.ok).toBe(true);
    // All 50 were answered correctly, but only the first 10
    // answered (in pin order) count, and the total stays 10.
    expect(data.result).toEqual({ correct: 10, total: 10, percent: 100 });
    expect(data.review).toHaveLength(10);
    expect(data.review.map((r) => r.id)).toEqual(mathsPin.questionIds.slice(0, 10));
    expect(data.review.map((r) => r.displayNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(data.limitedToFree).toBe(true);
  });

  it("a non-subscriber's scattered answers count wherever they sit in the pin", async () => {
    mocks.hasActiveSubscription.mockResolvedValue(false);
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    // Nothing in the first 10 pin positions is answered; the
    // answered questions are scattered through the rest of
    // the paper, all correct. They are the free 10 answered,
    // so the score is 10 out of 10 — viewing/jumping anywhere
    // and answering there is exactly what counts.
    const body = {
      subject: "mathematics",
      year: 2024,
      answers: paper.questions.map((q, i) => ({
        id: q.id,
        chosen: i < 10 ? null : (q.correct as string | null),
      })),
    };
    const res = await POST(postRequest(body));
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      result: { correct: number; total: number; percent: number };
      review: { id: string; chosen: string | null; displayNumber: number }[];
      limitedToFree?: boolean;
    };
    expect(data.result).toEqual({ correct: 10, total: 10, percent: 100 });
    // The first 10 answered in pin order are pin positions
    // 11-20; the remaining answered questions are not reviewed.
    expect(data.review).toHaveLength(10);
    expect(data.review.map((r) => r.id)).toEqual(mathsPin.questionIds.slice(10, 20));
    expect(data.review.map((r) => r.displayNumber)).toEqual([
      11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
    ]);
    expect(data.review.every((r) => r.chosen !== null)).toBe(true);
    expect(data.limitedToFree).toBe(true);
  });

  it("fewer than 10 scattered answers are still scored out of 10, reviewed in pin order", async () => {
    mocks.hasActiveSubscription.mockResolvedValue(false);
    // A shuffled pin, so pin order is not paper order: the
    // review must follow the pin, not the submission order
    // and not the paper.
    const reversed = [...mathsPin.questionIds].reverse();
    mathsPin = { questionIds: reversed };
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    const byId = new Map(paper.questions.map((q) => [q.id, q]));
    const wrongLetter = (id: string) =>
      ["A", "B", "C", "D"].find((letter) => letter !== byId.get(id)!.correct)!;
    // Answered at pin positions 6, 21 and 50 (1-based): two
    // correct, one wrong, submitted in scrambled order.
    const answeredPinIndices = [5, 20, 49];
    const chosenById = new Map<string, string>([
      [reversed[5], wrongLetter(reversed[5])],
      [reversed[20], byId.get(reversed[20])!.correct as string],
      [reversed[49], byId.get(reversed[49])!.correct as string],
    ]);
    const answers = [...chosenById.entries()]
      .reverse()
      .map(([id, chosen]) => ({ id, chosen: chosen as string | null }));
    // Unanswered questions ride along as nulls, as the room sends them.
    for (const q of paper.questions) {
      if (!chosenById.has(q.id)) answers.push({ id: q.id, chosen: null });
    }
    const res = await POST(
      postRequest({ subject: "mathematics", year: 2024, answers }),
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      result: { correct: number; total: number; percent: number };
      review: { id: string; chosen: string | null; displayNumber: number }[];
      limitedToFree?: boolean;
    };
    // 2 correct out of the free 10, even though only 3 were answered.
    expect(data.result).toEqual({ correct: 2, total: 10, percent: 20 });
    // Review covers only the answered questions, in pin order.
    expect(data.review.map((r) => r.id)).toEqual(
      answeredPinIndices.map((index) => reversed[index]),
    );
    expect(data.review.map((r) => r.displayNumber)).toEqual([6, 21, 50]);
    expect(data.limitedToFree).toBe(true);
  });

  it("answering more than 10 scattered questions scores only the first 10 answered", async () => {
    mocks.hasActiveSubscription.mockResolvedValue(false);
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    // 15 scattered answers: the first 10 answered in pin
    // order are all WRONG, the 5 answered after them are all
    // correct. Only the first 10 answered count, so the
    // score is 0 out of 10 and the later correct answers are
    // neither scored nor reviewed.
    const answeredPinIndices = [0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36, 39, 42];
    const answers = paper.questions.map((q, i) => {
      const position = answeredPinIndices.indexOf(i);
      if (position === -1) return { id: q.id, chosen: null as string | null };
      const chosen =
        position < 10
          ? ["A", "B", "C", "D"].find((letter) => letter !== q.correct)!
          : (q.correct as string);
      return { id: q.id, chosen: chosen as string | null };
    });
    const res = await POST(
      postRequest({ subject: "mathematics", year: 2024, answers }),
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      result: { correct: number; total: number; percent: number };
      review: { id: string; displayNumber: number }[];
      limitedToFree?: boolean;
    };
    expect(data.result).toEqual({ correct: 0, total: 10, percent: 0 });
    expect(data.review).toHaveLength(10);
    expect(data.review.map((r) => r.id)).toEqual(
      answeredPinIndices.slice(0, 10).map((index) => mathsPin.questionIds[index]),
    );
    expect(data.review.map((r) => r.displayNumber)).toEqual(
      answeredPinIndices.slice(0, 10).map((index) => index + 1),
    );
    expect(data.limitedToFree).toBe(true);
  });

  it("a non-subscriber's capped review follows their shuffled pin order", async () => {
    mocks.hasActiveSubscription.mockResolvedValue(false);
    // A shuffled pin: the first 10 answered in pin order are
    // the REVERSED first 10, whatever the paper order is.
    const reversed = [...mathsPin.questionIds].reverse();
    mathsPin = { questionIds: reversed };
    const res = await POST(postRequest(await allCorrectBody()));
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      result: { correct: number; total: number; percent: number };
      review: { id: string }[];
    };
    expect(data.result).toEqual({ correct: 10, total: 10, percent: 100 });
    expect(data.review.map((r) => r.id)).toEqual(reversed.slice(0, 10));
  });

  it("refuses a 0-answer submission with 400 and no review", async () => {
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    const res = await POST(
      postRequest({
        subject: "mathematics",
        year: 2024,
        answers: paper.questions.map((q) => ({ id: q.id, chosen: null })),
      }),
    );
    expect(res.status).toBe(400);
    const data = (await res.json()) as { error: string; review?: unknown; result?: unknown };
    expect(data.error).toContain("at least one question");
    expect(data).not.toHaveProperty("review");
    expect(data).not.toHaveProperty("result");
    // The scoring budget was never touched for a submission
    // that was never scored.
    expect(rateLimitMocks.recordHit).not.toHaveBeenCalled();
  });

  it("refuses a submission with no pin — a test that was never started", async () => {
    mocks.getWaecSession.mockResolvedValue(null);
    const res = await POST(postRequest(await allCorrectBody()));
    expect(res.status).toBe(404);
  });

  it("refuses a signed-out student", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    const res = await POST(postRequest(await allCorrectBody()));
    expect(res.status).toBe(401);
  });

  it("returns 404 for a paper that does not exist", async () => {
    const res = await POST(
      postRequest({ subject: "chemistry", year: 2015, answers: [] }),
    );
    expect(res.status).toBe(404);
  });

  it("returns 400 for a malformed body", async () => {
    const badBodies: unknown[] = [
      { subject: "mathematics", year: 2024 },
      { subject: "mathematics", year: "2024", answers: [] },
      { subject: "mathematics", year: 2024, answers: [{ id: "waec-mat-2024-001" }] },
      { subject: "mathematics", year: 2024, answers: [{ id: 1, chosen: "A" }] },
      new Request("http://localhost/api/waec/attempts", { method: "POST", body: "{bad json" }),
    ];
    for (const body of badBodies) {
      const req = body instanceof Request ? body : postRequest(body);
      expect((await POST(req)).status).toBe(400);
    }
  });

  it("returns 400 for an unknown question id or an invalid letter", async () => {
    const unknown = await POST(
      postRequest({
        subject: "mathematics",
        year: 2024,
        answers: [{ id: "waec-mat-2024-999", chosen: "A" }],
      }),
    );
    expect(unknown.status).toBe(400);
    const badLetter = await POST(
      postRequest({
        subject: "mathematics",
        year: 2024,
        answers: [{ id: "waec-mat-2024-001", chosen: "E" }],
      }),
    );
    expect(badLetter.status).toBe(400);
  });

  it("consults the rate limiter and counts a scoring against it", async () => {
    const res = await POST(postRequest(await allCorrectBody()));
    expect(res.status).toBe(200);
    expect(rateLimitMocks.isBlocked).toHaveBeenCalledWith("waec-scoring:user:user-1");
    expect(rateLimitMocks.isBlocked).toHaveBeenCalledWith("waec-scoring:ip:1.2.3.4");
    expect(rateLimitMocks.recordHit).toHaveBeenCalledTimes(2);
  });

  it("returns 429 when the account is rate-limited", async () => {
    rateLimitMocks.isBlocked.mockResolvedValueOnce({
      blocked: true,
      retryAfterSeconds: 120,
    });
    const res = await POST(postRequest(await allCorrectBody()));
    expect(res.status).toBe(429);
  });
});
