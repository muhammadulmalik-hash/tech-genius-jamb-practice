import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, POST } from "./route";
import { assembleMockAvailable } from "@/lib/jamb";
import { loadAllBanks, loadQuestionBank } from "@/lib/questions";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  deleteMany: vi.fn().mockResolvedValue({ count: 3 }),
  getCurrentUser: vi.fn(),
  hasActiveSubscription: vi.fn(),
}));

const rateLimitMocks = vi.hoisted(() => ({
  isBlocked: vi.fn(),
  recordHit: vi.fn(),
  clientIp: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { attempt: { create: mocks.create, deleteMany: mocks.deleteMany } },
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: mocks.getCurrentUser,
}));

vi.mock("@/lib/subscription", () => ({
  hasActiveSubscription: mocks.hasActiveSubscription,
}));

/** Scoring is rate-limited (see src/lib/rateLimit) — the route
 * counts every scoring against the account and the address.
 * The limiter itself is tested in rateLimit.test.ts; here it is
 * mocked so the scoring tests run without the database, and two
 * tests prove the route actually consults it. */
vi.mock("@/lib/rateLimit", () => ({
  ATTEMPTS_USER_RULE: { max: 30, windowMs: 60 * 60 * 1000, blockMs: 60 * 60 * 1000 },
  ATTEMPTS_IP_RULE: { max: 120, windowMs: 60 * 60 * 1000, blockMs: 60 * 60 * 1000 },
  attemptsUserKey: (userId: string) => `attempts:user:${userId}`,
  attemptsIpKey: (ip: string) => `attempts:ip:${ip}`,
  clientIp: rateLimitMocks.clientIp,
  isBlocked: rateLimitMocks.isBlocked,
  recordHit: rateLimitMocks.recordHit,
  retryAfterMessage: (seconds: number) =>
    `Try again in ${Math.max(1, Math.ceil(seconds / 60))} minute(s).`,
}));

beforeEach(() => {
  rateLimitMocks.isBlocked.mockClear();
  rateLimitMocks.recordHit.mockClear();
  rateLimitMocks.clientIp.mockClear();
  rateLimitMocks.isBlocked.mockResolvedValue({ blocked: false, retryAfterSeconds: 0 });
  rateLimitMocks.recordHit.mockResolvedValue({ blocked: false, retryAfterSeconds: 0 });
  rateLimitMocks.clientIp.mockReturnValue("1.2.3.4");
});

function postRequest(body: unknown): Request {
  return new Request("http://localhost/api/attempts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/**
 * A real practice submission from the actual Physics bank: the
 * first `count` questions, answered by `choose`. The ids and the
 * correct options come from the bank file itself, so this is the
 * route end to end — ids in, server-computed score out.
 */
async function physicsSubmission(
  count: number,
  choose: (q: { id: string; answer: number }, i: number) => number | null,
) {
  const bank = await loadQuestionBank("physics");
  return {
    mode: "practice" as const,
    title: "Physics Practice",
    durationMin: null,
    subjects: ["physics"],
    answers: bank.slice(0, count).map((q, i) => ({ id: q.id, chosen: choose(q, i) })),
  };
}

describe("DELETE /api/attempts", () => {
  it("deletes only the signed-in student's own sessions", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    const res = await DELETE();
    expect(res.status).toBe(200);
    expect(mocks.deleteMany).toHaveBeenCalledWith({ where: { userId: "user-1" } });
    expect(await res.json()).toEqual({ ok: true, deleted: 3 });
  });

  it("refuses without sign-in", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    const res = await DELETE();
    expect(res.status).toBe(401);
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });
});

describe("POST /api/attempts", () => {
  it("scores a practice session on the server and saves it", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(true);
    mocks.create.mockResolvedValue({ id: "attempt-1" });
    // 3 questions: 2 right, 1 wrong — 2 of 3 is 67 out of 100.
    const body = await physicsSubmission(3, (q, i) =>
      i === 2 ? (q.answer + 1) % 4 : q.answer,
    );
    const res = await POST(postRequest(body));
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      ok: boolean;
      id: string;
      savedToAccount: boolean;
      result: { totalScore: number; totalPossible: number; subjects: { correct: number }[] };
      review: { locked: boolean; correctAnswer?: number }[];
    };
    expect(data.ok).toBe(true);
    expect(data.id).toBe("attempt-1");
    expect(data.savedToAccount).toBe(true);
    expect(data.result.totalScore).toBe(67);
    expect(data.result.totalPossible).toBe(100);
    expect(data.result.subjects[0].correct).toBe(2);
    // A subscriber reviews everything, with the answers.
    expect(data.review).toHaveLength(3);
    expect(data.review.every((e) => !e.locked && typeof e.correctAnswer === "number")).toBe(true);
    // The saved attempt carries the server-computed score and the
    // server-looked-up questions — nothing the client sent.
    expect(mocks.create).toHaveBeenCalledTimes(1);
    const saved = mocks.create.mock.calls[0][0].data;
    expect(saved.userId).toBe("user-1");
    expect(saved.totalScore).toBe(67);
    expect(saved.correct).toBe(2);
    expect(saved.total).toBe(3);
    expect(saved.questions).toHaveLength(3);
    expect(saved.questions[0].answer).toBeDefined();
    expect(saved.answers).toEqual(body.answers.map((a) => a.chosen));
  });

  it("ignores a client-sent score — the server computes it", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(true);
    mocks.create.mockResolvedValue({ id: "attempt-1" });
    // All 3 wrong, but the body carries a fake 400/400 with it.
    const body = await physicsSubmission(3, (q) => (q.answer + 1) % 4);
    const tampered = {
      ...body,
      totalScore: 400,
      result: {
        mode: "practice",
        title: "Physics Practice",
        answers: body.answers.map((a) => a.chosen),
        subjects: [{ subject: "physics", correct: 3, total: 3, score: 100 }],
        totalScore: 400,
        totalPossible: 100,
        autoSubmitted: false,
      },
    };
    const res = await POST(postRequest(tampered));
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      result: { totalScore: number };
    };
    expect(data.result.totalScore).toBe(0);
    expect(mocks.create.mock.calls[0][0].data.totalScore).toBe(0);
  });

  it("rejects an unknown question id", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(true);
    const body = await physicsSubmission(3, (q) => q.answer);
    body.answers[0] = { id: "phy-99999", chosen: 0 };
    const res = await POST(postRequest(body));
    expect(res.status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("rejects the old {result, exam} body outright", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(true);
    const res = await POST(
      postRequest({
        result: {
          mode: "practice",
          title: "Physics Practice",
          answers: [0, 1, 2],
          subjects: [{ subject: "physics", correct: 3, total: 3, score: 100 }],
          totalScore: 100,
          totalPossible: 100,
          autoSubmitted: false,
        },
        exam: { questions: [] },
      }),
    );
    expect(res.status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("a non-subscriber who answered more than 10 gets a 402 and no score at all", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.create.mockClear();
    // 12 answered: the first 10 with 2 wrong, the last 2 right.
    const body = await physicsSubmission(12, (q, i) =>
      i === 1 || i === 3 ? (q.answer + 1) % 4 : q.answer,
    );
    const res = await POST(postRequest(body));
    // The paywall is enforced before scoring: no score and no
    // review come back at all — the score itself is the paid
    // value of a mock, so returning it would hand the product
    // to a non-payer for free. Nothing is written either.
    expect(res.status).toBe(402);
    const data = (await res.json()) as {
      error?: string;
      result?: unknown;
      review?: unknown;
      savedToAccount?: boolean;
    };
    expect(data.error).toMatch(/Subscribe for full usage/);
    expect(data.result).toBeUndefined();
    expect(data.review).toBeUndefined();
    expect(data.savedToAccount).toBeUndefined();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("a non-subscriber with 10 or fewer answers saves normally", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.create.mockResolvedValue({ id: "attempt-1" });
    const body = await physicsSubmission(10, (q) => q.answer);
    const res = await POST(postRequest(body));
    expect(res.status).toBe(200);
    const data = (await res.json()) as { savedToAccount: boolean };
    expect(data.savedToAccount).toBe(true);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it("a non-subscriber's review holds only the free-review set, nothing else", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.create.mockResolvedValue({ id: "attempt-1" });
    // 10 answered: the 2nd and 4th wrong, the rest right. The
    // review must hold just those two — no locked entries, and
    // no stem or option from any other question in it at all.
    const body = await physicsSubmission(10, (q, i) =>
      i === 1 || i === 3 ? (q.answer + 1) % 4 : q.answer,
    );
    const res = await POST(postRequest(body));
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      review: { id: string; locked: boolean; correctAnswer?: number; question: string }[];
    };
    expect(data.review).toHaveLength(2);
    expect(data.review.every((e) => !e.locked && typeof e.correctAnswer === "number")).toBe(true);
    expect(data.review.map((e) => e.id)).toEqual([
      body.answers[1].id,
      body.answers[3].id,
    ]);
    const bank = await loadQuestionBank("physics");
    for (const q of bank.slice(0, 10)) {
      if (q.id !== body.answers[1].id && q.id !== body.answers[3].id) {
        expect(JSON.stringify(data.review)).not.toContain(q.question);
      }
    }
  });

  it("counts a scoring against the account and the address limits", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(true);
    mocks.create.mockResolvedValue({ id: "attempt-1" });
    const body = await physicsSubmission(3, (q) => q.answer);
    const res = await POST(postRequest(body));
    expect(res.status).toBe(200);
    // One hit per limit, for the account that scored and the
    // address it came from — the limiter itself is tested in
    // rateLimit.test.ts; this proves the route consults it.
    expect(rateLimitMocks.recordHit).toHaveBeenCalledTimes(2);
    expect(rateLimitMocks.recordHit).toHaveBeenCalledWith(
      "attempts:user:user-1",
      expect.any(Object),
    );
    expect(rateLimitMocks.recordHit).toHaveBeenCalledWith(
      "attempts:ip:1.2.3.4",
      expect.any(Object),
    );
  });

  it("refuses a scoring when the account or the address is rate-limited", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(true);
    mocks.create.mockClear();
    rateLimitMocks.isBlocked.mockResolvedValue({ blocked: true, retryAfterSeconds: 120 });
    const body = await physicsSubmission(3, (q) => q.answer);
    const res = await POST(postRequest(body));
    expect(res.status).toBe(429);
    const data = (await res.json()) as { error?: string };
    expect(data.error).toMatch(/Too many scoring requests/);
    // Nothing was scored or saved — the limiter stopped it
    // before the expensive work.
    expect(rateLimitMocks.recordHit).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("scores a full real mock 400/400 when every answer is right", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(true);
    mocks.create.mockResolvedValue({ id: "attempt-1" });
    // A real 180-question mock from the actual banks, answered
    // perfectly: the server must score it 400/400 from the ids
    // alone, with the whole review unlocked for a subscriber.
    const banks = await loadAllBanks();
    const exam = assembleMockAvailable(["mathematics", "physics", "chemistry"], banks, false);
    expect(exam.questions).toHaveLength(180);
    const body = {
      mode: "mock" as const,
      title: exam.title,
      durationMin: exam.durationMin,
      subjects: exam.sections.map((s) => s.subject),
      answers: exam.questions.map((q) => ({ id: q.id, chosen: q.answer })),
    };
    const res = await POST(postRequest(body));
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      result: { totalScore: number; totalPossible: number };
      review: { locked: boolean }[];
      savedToAccount: boolean;
    };
    expect(data.result.totalScore).toBe(400);
    expect(data.result.totalPossible).toBe(400);
    expect(data.review).toHaveLength(180);
    expect(data.review.every((e) => !e.locked)).toBe(true);
    expect(data.savedToAccount).toBe(true);
    expect(mocks.create.mock.calls[0][0].data.totalScore).toBe(400);
  });

  it("refuses without sign-in", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    const body = await physicsSubmission(3, (q) => q.answer);
    const res = await POST(postRequest(body));
    expect(res.status).toBe(401);
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
