import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { loadQuestionBank } from "@/lib/questions";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getPinnedQuestion: vi.fn(),
  getPinnedQuestions: vi.fn(),
  recordQuestionView: vi.fn(),
  checkQuestionView: vi.fn(),
  checkQuestionRun: vi.fn(),
  hasActiveSubscription: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {},
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: mocks.getCurrentUser,
}));

vi.mock("@/lib/examSession", () => ({
  getPinnedQuestion: mocks.getPinnedQuestion,
  getPinnedQuestions: mocks.getPinnedQuestions,
  recordQuestionView: mocks.recordQuestionView,
  checkQuestionView: mocks.checkQuestionView,
  checkQuestionRun: mocks.checkQuestionRun,
  FREE_VIEW_LIMIT: 10,
}));

vi.mock("@/lib/subscription", () => ({
  hasActiveSubscription: mocks.hasActiveSubscription,
}));

function getRequest(sessionKey: string, index: string, extra = ""): Request {
  return new Request(
    `http://localhost/api/exam-questions?sessionKey=${encodeURIComponent(sessionKey)}&index=${index}${extra}`,
    { method: "GET" },
  );
}

function runRequest(sessionKey: string, indices: string, extra = ""): Request {
  return new Request(
    `http://localhost/api/exam-questions?sessionKey=${encodeURIComponent(sessionKey)}&indices=${indices}${extra}`,
    { method: "GET" },
  );
}

beforeEach(() => {
  mocks.getCurrentUser.mockClear();
  mocks.getPinnedQuestion.mockClear();
  mocks.getPinnedQuestions.mockClear();
  mocks.recordQuestionView.mockClear();
  mocks.checkQuestionView.mockClear();
  mocks.checkQuestionRun.mockClear();
  mocks.hasActiveSubscription.mockClear();
  mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
  mocks.getPinnedQuestion.mockResolvedValue(null);
  mocks.getPinnedQuestions.mockResolvedValue(null);
  // A subscriber by default, so the existing serve tests run
  // uncapped; the free-viewing and level-check budget tests
  // below switch this off.
  mocks.hasActiveSubscription.mockResolvedValue(true);
  mocks.recordQuestionView.mockResolvedValue({ allowed: true, alreadyViewed: false });
  mocks.checkQuestionView.mockResolvedValue({ allowed: true, alreadyViewed: false });
  mocks.checkQuestionRun.mockResolvedValue([]);
});

describe("GET /api/exam-questions", () => {
  it("serves one pinned question — the stem only, never the answer or explanation", async () => {
    const bank = await loadQuestionBank("physics", 1);
    const first = bank[0];
    mocks.getPinnedQuestion.mockResolvedValue({
      id: first.id,
      subject: "physics",
      batch: 1,
      mode: "practice",
      title: "Physics Practice",
      durationMin: null,
    });
    const res = await GET(getRequest("practice:physics:count=25:timed=0:shuffle=1:batch=1", "0"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    const data = (await res.json()) as {
      question: {
        id: string;
        topic: string;
        question: string;
        options: string[];
        subject: string;
        answer?: number;
        explanation?: string;
      };
    };
    expect(data.question.id).toBe(first.id);
    expect(data.question.topic).toBe(first.topic);
    expect(data.question.question).toBe(first.question);
    expect(data.question.options).toEqual(first.options);
    expect(data.question.subject).toBe("physics");
    expect(data.question).not.toHaveProperty("answer");
    expect(data.question).not.toHaveProperty("explanation");
    // One question, not the exam: nothing else from the bank
    // is in the response at all.
    const json = JSON.stringify(data);
    for (const q of bank.slice(1, 6)) expect(json).not.toContain(q.question);
    expect(mocks.getPinnedQuestion).toHaveBeenCalledWith(
      "user-1",
      "practice:physics:count=25:timed=0:shuffle=1:batch=1",
      0,
    );
  });

  it("serves a different question for a different index of the same pinned exam", async () => {
    const bank = await loadQuestionBank("physics", 1);
    mocks.getPinnedQuestion.mockImplementation(
      async (_userId: string, _key: string, index: number) => ({
        id: bank[index].id,
        subject: "physics",
        batch: 1,
        mode: "practice",
        title: "Physics Practice",
        durationMin: null,
      }),
    );
    const res0 = await GET(getRequest("k", "0"));
    const res1 = await GET(getRequest("k", "1"));
    const q0 = ((await res0.json()) as { question: { id: string } }).question;
    const q1 = ((await res1.json()) as { question: { id: string } }).question;
    expect(q0.id).toBe(bank[0].id);
    expect(q1.id).toBe(bank[1].id);
    expect(q0.id).not.toBe(q1.id);
  });

  it("refuses without sign-in", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    const res = await GET(getRequest("k", "0"));
    expect(res.status).toBe(401);
    expect(mocks.getPinnedQuestion).not.toHaveBeenCalled();
  });

  it("returns 404 when there is no pin, or the index is outside the pinned exam", async () => {
    const res = await GET(getRequest("k", "0"));
    expect(res.status).toBe(404);
    expect((await res.json()) as { error: string }).toEqual({
      error: "That question is not part of this test.",
    });
  });

  it("rejects a missing, non-integer or negative index", async () => {
    for (const index of ["", "1.5", "-1", "abc"]) {
      const res = await GET(getRequest("k", index));
      expect(res.status).toBe(400);
    }
    expect(mocks.getPinnedQuestion).not.toHaveBeenCalled();
  });

  it("rejects a request that names a question by id — there is no id parameter", async () => {
    const bank = await loadQuestionBank("physics", 1);
    const res = await GET(getRequest("k", "0", `&id=${bank[5].id}`));
    expect(res.status).toBe(400);
    expect(mocks.getPinnedQuestion).not.toHaveBeenCalled();
  });

  it("rejects an empty sessionKey", async () => {
    const res = await GET(getRequest("", "0"));
    expect(res.status).toBe(400);
    expect(mocks.getPinnedQuestion).not.toHaveBeenCalled();
  });

  it("a subscriber is never capped: the view budget is not checked or recorded", async () => {
    const bank = await loadQuestionBank("physics", 1);
    mocks.getPinnedQuestion.mockResolvedValue({
      id: bank[0].id,
      subject: "physics",
      batch: 1,
      mode: "practice",
      title: "Physics Practice",
      durationMin: null,
    });
    const res = await GET(getRequest("k", "57"));
    expect(res.status).toBe(200);
    expect(mocks.hasActiveSubscription).toHaveBeenCalledWith("user-1");
    expect(mocks.recordQuestionView).not.toHaveBeenCalled();
  });

  it("a non-subscriber may open a new ordinary question, and the view is recorded", async () => {
    const bank = await loadQuestionBank("physics", 1);
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.getPinnedQuestion.mockResolvedValue({
      id: bank[0].id,
      subject: "physics",
      batch: 1,
      mode: "practice",
      title: "Physics Practice",
      durationMin: null,
    });
    const res = await GET(getRequest("k", "57"));
    expect(res.status).toBe(200);
    expect(mocks.recordQuestionView).toHaveBeenCalledWith("user-1", "k", 57);
    const data = (await res.json()) as { question: { id: string } };
    expect(data.question.id).toBe(bank[0].id);
  });

  it("a non-subscriber re-opening a viewed question is served — a re-open costs nothing", async () => {
    const bank = await loadQuestionBank("physics", 1);
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.recordQuestionView.mockResolvedValue({ allowed: true, alreadyViewed: true });
    mocks.getPinnedQuestion.mockResolvedValue({
      id: bank[0].id,
      subject: "physics",
      batch: 1,
      mode: "practice",
      title: "Physics Practice",
      durationMin: null,
    });
    const res = await GET(getRequest("k", "57"));
    expect(res.status).toBe(200);
    expect(mocks.recordQuestionView).toHaveBeenCalledWith("user-1", "k", 57);
  });

  it("a non-subscriber opening an 11th distinct question in an ordinary Mock is served — viewing is free", async () => {
    const bank = await loadQuestionBank("physics", 1);
    const sessionKey = "mock:physics:shuffle=1:batch=1:group=1";
    mocks.hasActiveSubscription.mockResolvedValue(false);
    // Even when the recorded view is past the old 10-stem budget,
    // an ordinary Practice/Mock stem is never refused: the
    // subscribe prompt comes on answering an 11th question, not
    // on viewing one.
    mocks.recordQuestionView.mockResolvedValue({ allowed: false, alreadyViewed: false });
    mocks.getPinnedQuestion.mockResolvedValue({
      id: bank[0].id,
      subject: "physics",
      batch: 1,
      mode: "mock",
      title: "Physics Mock",
      durationMin: null,
    });
    const res = await GET(getRequest(sessionKey, "42"));
    expect(res.status).toBe(200);
    const data = (await res.json()) as { question: { id: string } };
    expect(data.question.id).toBe(bank[0].id);
    expect(mocks.recordQuestionView).toHaveBeenCalledWith("user-1", sessionKey, 42);
    expect(mocks.checkQuestionView).not.toHaveBeenCalled();
  });

  it("a non-subscriber opening an 11th distinct level-check question gets a 402 with needsSubscription — and no stem", async () => {
    const bank = await loadQuestionBank("physics", 1);
    const sessionKey = "level:mock:biology,chemistry,physics:batch=1:group=1";
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.recordQuestionView.mockResolvedValue({ allowed: false, alreadyViewed: false });
    mocks.getPinnedQuestion.mockResolvedValue({
      id: bank[0].id,
      subject: "physics",
      batch: 1,
      mode: "mock",
      title: "Level Check",
      durationMin: null,
    });
    const res = await GET(getRequest(sessionKey, "42"));
    expect(res.status).toBe(402);
    const data = (await res.json()) as {
      error: string;
      needsSubscription?: boolean;
      freeViewLimit?: number;
    };
    expect(data.needsSubscription).toBe(true);
    expect(data.freeViewLimit).toBe(10);
    expect(data.error).toContain("10 free questions");
    // The refusal carries no question at all.
    expect(JSON.stringify(data)).not.toContain(bank[0].question);
    expect(mocks.recordQuestionView).toHaveBeenCalledWith("user-1", sessionKey, 42);
  });

  it("an unpinned index is a 404, not a 402 — and no view is recorded", async () => {
    mocks.hasActiveSubscription.mockResolvedValue(false);
    const res = await GET(getRequest("k", "0"));
    expect(res.status).toBe(404);
    expect(mocks.recordQuestionView).not.toHaveBeenCalled();
  });

  it("an ordinary Practice prefetch serves the stem without checking or recording the view", async () => {
    const bank = await loadQuestionBank("physics", 1);
    const sessionKey = "practice:physics:count=40:timed=0:shuffle=1:batch=1";
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.getPinnedQuestion.mockResolvedValue({
      id: bank[0].id,
      subject: "physics",
      batch: 1,
      mode: "practice",
      title: "Physics Practice",
      durationMin: null,
    });
    const res = await GET(getRequest(sessionKey, "57", "&prefetch=1"));
    expect(res.status).toBe(200);
    const data = (await res.json()) as { question: { id: string } };
    expect(data.question.id).toBe(bank[0].id);
    // Viewing is free, so there is no budget to check; and a
    // prefetch records nothing — the view is recorded by the
    // display fetch when the student opens it.
    expect(mocks.checkQuestionView).not.toHaveBeenCalled();
    expect(mocks.recordQuestionView).not.toHaveBeenCalled();
  });

  it("an ordinary Mock prefetch of an 11th distinct question is served — and nothing is checked or recorded", async () => {
    const bank = await loadQuestionBank("physics", 1);
    const sessionKey = "mock:physics:shuffle=1:batch=1:group=1";
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.checkQuestionView.mockResolvedValue({ allowed: false, alreadyViewed: false });
    mocks.getPinnedQuestion.mockResolvedValue({
      id: bank[0].id,
      subject: "physics",
      batch: 1,
      mode: "mock",
      title: "Physics Mock",
      durationMin: null,
    });
    const res = await GET(getRequest(sessionKey, "42", "&prefetch=1"));
    expect(res.status).toBe(200);
    const data = (await res.json()) as { question: { id: string } };
    expect(data.question.id).toBe(bank[0].id);
    expect(mocks.checkQuestionView).not.toHaveBeenCalled();
    expect(mocks.recordQuestionView).not.toHaveBeenCalled();
  });

  it("a level-check prefetch of an 11th distinct question is refused with 402 and no stem — and nothing is recorded", async () => {
    const bank = await loadQuestionBank("physics", 1);
    const sessionKey = "level:mock:biology,chemistry,physics:batch=1:group=1";
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.checkQuestionView.mockResolvedValue({ allowed: false, alreadyViewed: false });
    mocks.getPinnedQuestion.mockResolvedValue({
      id: bank[0].id,
      subject: "physics",
      batch: 1,
      mode: "mock",
      title: "Level Check",
      durationMin: null,
    });
    const res = await GET(getRequest(sessionKey, "42", "&prefetch=1"));
    expect(res.status).toBe(402);
    const data = (await res.json()) as {
      error: string;
      needsSubscription?: boolean;
      freeViewLimit?: number;
    };
    expect(data.needsSubscription).toBe(true);
    expect(data.freeViewLimit).toBe(10);
    expect(JSON.stringify(data)).not.toContain(bank[0].question);
    expect(mocks.checkQuestionView).toHaveBeenCalledWith("user-1", sessionKey, 42);
    expect(mocks.recordQuestionView).not.toHaveBeenCalled();
  });

  it("a level-check prefetch of a question already viewed is served", async () => {
    const bank = await loadQuestionBank("physics", 1);
    const sessionKey = "level:mock:biology,chemistry,physics:batch=1:group=1";
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.checkQuestionView.mockResolvedValue({ allowed: true, alreadyViewed: true });
    mocks.getPinnedQuestion.mockResolvedValue({
      id: bank[0].id,
      subject: "physics",
      batch: 1,
      mode: "mock",
      title: "Level Check",
      durationMin: null,
    });
    const res = await GET(getRequest(sessionKey, "57", "&prefetch=1"));
    expect(res.status).toBe(200);
    expect(mocks.checkQuestionView).toHaveBeenCalledWith("user-1", sessionKey, 57);
    expect(mocks.recordQuestionView).not.toHaveBeenCalled();
  });

  it("a prefetch for a subscriber is served without any budget check", async () => {
    const bank = await loadQuestionBank("physics", 1);
    mocks.getPinnedQuestion.mockResolvedValue({
      id: bank[0].id,
      subject: "physics",
      batch: 1,
      mode: "practice",
      title: "Physics Practice",
      durationMin: null,
    });
    const res = await GET(getRequest("k", "57", "&prefetch=1"));
    expect(res.status).toBe(200);
    expect(mocks.checkQuestionView).not.toHaveBeenCalled();
    expect(mocks.recordQuestionView).not.toHaveBeenCalled();
  });

  it("a prefetch of an unpinned index is a 404, not a 402 — and nothing is checked or recorded", async () => {
    mocks.hasActiveSubscription.mockResolvedValue(false);
    const res = await GET(getRequest("k", "0", "&prefetch=1"));
    expect(res.status).toBe(404);
    expect(mocks.checkQuestionView).not.toHaveBeenCalled();
    expect(mocks.recordQuestionView).not.toHaveBeenCalled();
  });
});

describe("GET /api/exam-questions — a run of questions in one request", () => {
  /** A pinned run over the physics bank, as getPinnedQuestions resolves it. */
  async function pinRun(indices: number[]) {
    const bank = await loadQuestionBank("physics", 1);
    mocks.getPinnedQuestions.mockResolvedValue({
      batch: 1,
      mode: "practice",
      title: "Physics Practice",
      durationMin: null,
      questions: indices.map((index) => ({
        index,
        id: bank[index].id,
        subject: "physics",
      })),
    });
    return bank;
  }

  it("serves a run of pinned stems in one response — stems only, never answers", async () => {
    const bank = await pinRun([0, 1, 2]);
    const res = await GET(runRequest("k", "0,1,2"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    const data = (await res.json()) as {
      questions: { index: number; question: { id: string; question: string; answer?: number; explanation?: string } }[];
    };
    expect(data.questions.map((q) => q.index)).toEqual([0, 1, 2]);
    expect(data.questions.map((q) => q.question.id)).toEqual([
      bank[0].id,
      bank[1].id,
      bank[2].id,
    ]);
    for (const entry of data.questions) {
      expect(entry.question).not.toHaveProperty("answer");
      expect(entry.question).not.toHaveProperty("explanation");
    }
    expect(mocks.getPinnedQuestions).toHaveBeenCalledWith("user-1", "k", [0, 1, 2]);
    // A subscriber's run is never budget-checked, and a run
    // records no views for anyone.
    expect(mocks.checkQuestionRun).not.toHaveBeenCalled();
    expect(mocks.recordQuestionView).not.toHaveBeenCalled();
  });

  it("a free user's ordinary Mock run is served whole, past the old 10-stem budget", async () => {
    const bank = await pinRun([8, 9, 10, 11]);
    const sessionKey = "mock:physics:shuffle=1:batch=1:group=1";
    mocks.hasActiveSubscription.mockResolvedValue(false);
    // Even a run decision that would have withheld the last two
    // stems is never consulted for an ordinary Practice/Mock:
    // viewing and jumping to any question is free.
    mocks.checkQuestionRun.mockResolvedValue([
      { index: 8, allowed: true, alreadyViewed: false },
      { index: 9, allowed: true, alreadyViewed: false },
      { index: 10, allowed: false, alreadyViewed: false },
      { index: 11, allowed: false, alreadyViewed: false },
    ]);
    const res = await GET(runRequest(sessionKey, "8,9,10,11"));
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      questions: { index: number; question?: { id: string }; refused?: boolean }[];
    };
    expect(data.questions.map((q) => q.index)).toEqual([8, 9, 10, 11]);
    expect(data.questions.map((q) => q.question?.id)).toEqual([
      bank[8].id,
      bank[9].id,
      bank[10].id,
      bank[11].id,
    ]);
    expect(data.questions.some((q) => q.refused)).toBe(false);
    expect(mocks.checkQuestionRun).not.toHaveBeenCalled();
    // A run records no views: each stem's view is recorded by
    // the display fetch when the student opens it.
    expect(mocks.recordQuestionView).not.toHaveBeenCalled();
  });

  it("a free user's level-check run withholds every stem past the budget — refused entries, no stems", async () => {
    const bank = await pinRun([8, 9, 10, 11]);
    const sessionKey = "level:mock:biology,chemistry,physics:batch=1:group=1";
    mocks.hasActiveSubscription.mockResolvedValue(false);
    // Eight viewed, two of budget left: the run's first two
    // stems are served, the rest withheld.
    mocks.checkQuestionRun.mockResolvedValue([
      { index: 8, allowed: true, alreadyViewed: false },
      { index: 9, allowed: true, alreadyViewed: false },
      { index: 10, allowed: false, alreadyViewed: false },
      { index: 11, allowed: false, alreadyViewed: false },
    ]);
    const res = await GET(runRequest(sessionKey, "8,9,10,11"));
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      questions: { index: number; question?: { id: string }; refused?: boolean }[];
    };
    expect(data.questions[0].question?.id).toBe(bank[8].id);
    expect(data.questions[1].question?.id).toBe(bank[9].id);
    expect(data.questions[2]).toEqual({ index: 10, refused: true });
    expect(data.questions[3]).toEqual({ index: 11, refused: true });
    // The withheld stems are nowhere in the response.
    const json = JSON.stringify(data);
    expect(json).not.toContain(bank[10].question);
    expect(json).not.toContain(bank[11].question);
    expect(mocks.checkQuestionRun).toHaveBeenCalledWith("user-1", sessionKey, [8, 9, 10, 11]);
    // A run records no views: each stem's view is recorded by
    // the display fetch when the student opens it.
    expect(mocks.recordQuestionView).not.toHaveBeenCalled();
  });

  it("a free user's level-check run of already-viewed questions is served whole", async () => {
    await pinRun([0, 1]);
    const sessionKey = "level:mock:biology,chemistry,physics:batch=1:group=1";
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.checkQuestionRun.mockResolvedValue([
      { index: 0, allowed: true, alreadyViewed: true },
      { index: 1, allowed: true, alreadyViewed: true },
    ]);
    const res = await GET(runRequest(sessionKey, "0,1"));
    expect(res.status).toBe(200);
    const data = (await res.json()) as { questions: { question?: unknown }[] };
    expect(data.questions.every((q) => q.question)).toBe(true);
    expect(mocks.checkQuestionRun).toHaveBeenCalledWith("user-1", sessionKey, [0, 1]);
    expect(mocks.recordQuestionView).not.toHaveBeenCalled();
  });

  it("returns 404 when there is no pin, or an index is outside the pinned exam", async () => {
    const res = await GET(runRequest("k", "0,1,2"));
    expect(res.status).toBe(404);
    expect((await res.json()) as { error: string }).toEqual({
      error: "That question is not part of this test.",
    });
    expect(mocks.checkQuestionRun).not.toHaveBeenCalled();
  });

  it("rejects a malformed run — empty, non-integer, negative, over-long, or mixed with index", async () => {
    for (const indices of ["", "1,,2", "1.5,2", "-1,2", "abc", Array.from({ length: 21 }, (_, i) => i).join(",")]) {
      const res = await GET(runRequest("k", indices));
      expect(res.status).toBe(400);
    }
    const both = await GET(runRequest("k", "0,1", "&index=0"));
    expect(both.status).toBe(400);
    const byId = await GET(runRequest("k", "0,1", "&id=phy-1"));
    expect(byId.status).toBe(400);
    expect(mocks.getPinnedQuestions).not.toHaveBeenCalled();
  });

  it("refuses a run without sign-in", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    const res = await GET(runRequest("k", "0,1"));
    expect(res.status).toBe(401);
    expect(mocks.getPinnedQuestions).not.toHaveBeenCalled();
  });
});
