import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, POST } from "./route";
import { assembleMockAvailable } from "@/lib/jamb";
import { loadAllBanks, loadQuestionBank } from "@/lib/questions";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  findUnique: vi.fn(),
  upsert: vi.fn(),
  deleteMany: vi.fn().mockResolvedValue({ count: 3 }),
  offlineDeleteMany: vi.fn().mockResolvedValue({ count: 2 }),
  transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  getCurrentUser: vi.fn(),
  hasActiveSubscription: vi.fn(),
  captureException: vi.fn(),
}));

vi.mock("@sentry/nextjs", () => ({
  captureException: mocks.captureException,
}));

const rateLimitMocks = vi.hoisted(() => ({
  isBlocked: vi.fn(),
  recordHit: vi.fn(),
  clientIp: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: mocks.transaction,
    offlinePackAttempt: { deleteMany: mocks.offlineDeleteMany },
    attempt: {
      create: mocks.create,
      findUnique: mocks.findUnique,
      upsert: mocks.upsert,
      deleteMany: mocks.deleteMany,
    },
  },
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
  mocks.create.mockClear();
  mocks.findUnique.mockClear();
  mocks.upsert.mockClear();
  mocks.captureException.mockClear();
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
  it("deletes only the signed-in student's own sessions, offline synced included", async () => {
    mocks.deleteMany.mockClear();
    mocks.offlineDeleteMany.mockClear();
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    const res = await DELETE();
    expect(res.status).toBe(200);
    expect(mocks.deleteMany).toHaveBeenCalledWith({ where: { userId: "user-1" } });
    // Synced offline-pack tests sit in Recent sessions too, so
    // Clear history must remove them with the online sessions.
    expect(mocks.offlineDeleteMany).toHaveBeenCalledWith({
      where: { userId: "user-1" },
    });
    expect(await res.json()).toEqual({ ok: true, deleted: 5 });
  });

  it("refuses without sign-in", async () => {
    mocks.deleteMany.mockClear();
    mocks.offlineDeleteMany.mockClear();
    mocks.getCurrentUser.mockResolvedValue(null);
    const res = await DELETE();
    expect(res.status).toBe(401);
    expect(mocks.deleteMany).not.toHaveBeenCalled();
    expect(mocks.offlineDeleteMany).not.toHaveBeenCalled();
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

  it("the final submit replaces the leave auto-submit's attempt — one row per sitting", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(true);
    // The sitting's identity: the session key and the start
    // time the leave auto-submit and the final submit share.
    const sessionKey = "mock:mathematics,physics,chemistry:shuffle=1:batch=1:group=1";
    const startedAt = 1700000000000;
    const body = {
      ...(await physicsSubmission(3, (q) => q.answer)),
      sessionKey,
      startedAt,
    };
    // The leave auto-submit (a refresh, a close) saves the
    // sitting first.
    mocks.findUnique.mockResolvedValue(null);
    mocks.upsert.mockResolvedValue({ id: "attempt-1" });
    const leaveRes = await POST(postRequest({ ...body, autoSubmitted: true }));
    expect(leaveRes.status).toBe(200);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
    const leaveUpsert = mocks.upsert.mock.calls[0][0];
    expect(leaveUpsert.where).toEqual({
      userId_sessionKey_startedAt: {
        userId: "user-1",
        sessionKey,
        startedAt: new Date(startedAt),
      },
    });
    expect(leaveUpsert.create.autoSubmitted).toBe(true);
    expect(leaveUpsert.create.sessionKey).toBe(sessionKey);
    expect(leaveUpsert.create.startedAt).toEqual(new Date(startedAt));

    // The refreshed test resumes and the student finishes it:
    // the final submit upserts the SAME row (the lookup finds
    // the auto-submit's attempt), so the sitting is one saved
    // attempt — the mock group advances exactly once.
    mocks.findUnique.mockResolvedValue({ id: "attempt-1", autoSubmitted: true });
    const finalRes = await POST(postRequest({ ...body, autoSubmitted: false }));
    expect(finalRes.status).toBe(200);
    expect((await finalRes.json()).id).toBe("attempt-1");
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.upsert).toHaveBeenCalledTimes(2);
    const finalUpsert = mocks.upsert.mock.calls[1][0];
    expect(finalUpsert.where).toEqual(leaveUpsert.where);
    expect(finalUpsert.update.autoSubmitted).toBe(false);
  });

  it("a later sitting of the same test is its own attempt — the session key alone never merges them", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(true);
    // The same test taken again later (the mock group cycles
    // back to it) carries the same session key but a different
    // start time: it upserts under a different identity, so it
    // is a new row and the earlier attempt stands.
    const sessionKey = "mock:mathematics,physics,chemistry:shuffle=1:batch=1:group=1";
    const body = {
      ...(await physicsSubmission(3, (q) => q.answer)),
      sessionKey,
    };
    mocks.findUnique.mockResolvedValue(null);
    mocks.upsert.mockResolvedValue({ id: "attempt-2" });
    const res = await POST(
      postRequest({ ...body, startedAt: 1700604800000, autoSubmitted: false }),
    );
    expect(res.status).toBe(200);
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
    expect(mocks.upsert.mock.calls[0][0].where).toEqual({
      userId_sessionKey_startedAt: {
        userId: "user-1",
        sessionKey,
        startedAt: new Date(1700604800000),
      },
    });
  });

  it("an auto-submit never overwrites a final attempt", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(true);
    const sessionKey = "mock:mathematics,physics,chemistry:shuffle=1:batch=1:group=1";
    const startedAt = 1700000000000;
    // This sitting was already finished by the student; a leave
    // auto-submit racing in after it must change nothing.
    mocks.findUnique.mockResolvedValue({ id: "attempt-1", autoSubmitted: false });
    const body = {
      ...(await physicsSubmission(3, (q) => q.answer)),
      sessionKey,
      startedAt,
      autoSubmitted: true,
    };
    const res = await POST(postRequest(body));
    expect(res.status).toBe(200);
    const data = (await res.json()) as { id: string; savedToAccount: boolean };
    expect(data.id).toBe("attempt-1");
    expect(data.savedToAccount).toBe(true);
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("the results-page recovery re-save reports saved truthfully — same row, no false warning", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(true);
    const sessionKey = "mock:mathematics,physics,chemistry:shuffle=1:batch=1:group=1";
    const startedAt = 1700000000000;
    const body = {
      ...(await physicsSubmission(3, (q) => q.answer)),
      sessionKey,
      startedAt,
      autoSubmitted: true,
      save: true,
    };
    // The minimise leave-submit saves the sitting.
    mocks.findUnique.mockResolvedValue(null);
    mocks.upsert.mockResolvedValue({ id: "attempt-1" });
    const leaveRes = await POST(postRequest(body));
    expect((await leaveRes.json()).savedToAccount).toBe(true);
    // The results page then re-scores the pending submission
    // WITH saving (it used to force save off, so every
    // minimise reported "could not be saved" even though the
    // row was there). The upsert is keyed on the sitting, so
    // this replaces the same row and reports the truth.
    mocks.findUnique.mockResolvedValue({ id: "attempt-1", autoSubmitted: true });
    const recoverRes = await POST(postRequest(body));
    const recovered = await recoverRes.json();
    expect(recovered.id).toBe("attempt-1");
    expect(recovered.savedToAccount).toBe(true);
    expect(mocks.upsert).toHaveBeenCalledTimes(2);
    expect(mocks.upsert.mock.calls[1][0].where).toEqual(
      mocks.upsert.mock.calls[0][0].where,
    );
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.captureException).not.toHaveBeenCalled();
  });

  it("a genuine save failure still returns the score, reports not saved, and is captured", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(true);
    const sessionKey = "mock:mathematics,physics,chemistry:shuffle=1:batch=1:group=1";
    const body = {
      ...(await physicsSubmission(3, (q) => q.answer)),
      sessionKey,
      startedAt: 1700000000000,
      autoSubmitted: true,
      save: true,
    };
    mocks.findUnique.mockResolvedValue(null);
    mocks.upsert.mockRejectedValue(new Error("database is down"));
    const res = await POST(postRequest(body));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.savedToAccount).toBe(false);
    expect(data.id).toBeNull();
    expect(data.result.totalScore).toBe(100);
    expect(mocks.captureException).toHaveBeenCalledTimes(1);
    expect(mocks.captureException.mock.calls[0][1].extra).toEqual({
      mode: "practice",
      autoSubmitted: true,
      hasSittingIdentity: true,
    });
  });

  it("without a sitting identity it saves as before, a row of its own", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(true);
    mocks.create.mockResolvedValue({ id: "attempt-1" });
    // A client from before the sitting identity shipped sends
    // neither the session key nor the start time.
    const body = await physicsSubmission(3, (q) => q.answer);
    const res = await POST(postRequest(body));
    expect(res.status).toBe(200);
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.create).toHaveBeenCalledTimes(1);
    const saved = mocks.create.mock.calls[0][0].data;
    expect(saved.sessionKey).toBeNull();
    expect(saved.startedAt).toBeNull();
  });
});
