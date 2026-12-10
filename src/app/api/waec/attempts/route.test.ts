import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { loadWaecPaper } from "@/lib/waec";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  hasActiveSubscription: vi.fn(),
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

beforeEach(() => {
  mocks.getCurrentUser.mockReset();
  mocks.hasActiveSubscription.mockReset();
  rateLimitMocks.isBlocked.mockClear();
  rateLimitMocks.recordHit.mockClear();
  rateLimitMocks.clientIp.mockClear();
  mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
  mocks.hasActiveSubscription.mockResolvedValue(true);
  rateLimitMocks.isBlocked.mockResolvedValue({ blocked: false, retryAfterSeconds: 0 });
  rateLimitMocks.recordHit.mockResolvedValue({ blocked: false, retryAfterSeconds: 0 });
  rateLimitMocks.clientIp.mockReturnValue("1.2.3.4");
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
    };
    expect(data.ok).toBe(true);
    expect(data.result).toEqual({ correct: 50, total: 50, percent: 100 });
    expect(data.review).toHaveLength(50);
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

  it("refuses a signed-out student", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    const res = await POST(postRequest(await allCorrectBody()));
    expect(res.status).toBe(401);
  });

  it("refuses a non-subscriber with 402 and no score — WAEC is paid-only", async () => {
    mocks.hasActiveSubscription.mockResolvedValue(false);
    const res = await POST(postRequest(await allCorrectBody()));
    expect(res.status).toBe(402);
    const data = (await res.json()) as { needsSubscription: boolean };
    expect(data.needsSubscription).toBe(true);
  });

  it("returns 404 for a paper that does not exist", async () => {
    const res = await POST(
      postRequest({ subject: "chemistry", year: 2024, answers: [] }),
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
