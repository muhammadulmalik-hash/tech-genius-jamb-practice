import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { loadQuestionBank } from "@/lib/questions";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getPinnedQuestion: vi.fn(),
  recordQuestionView: vi.fn(),
  checkQuestionView: vi.fn(),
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
  recordQuestionView: mocks.recordQuestionView,
  checkQuestionView: mocks.checkQuestionView,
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

beforeEach(() => {
  mocks.getCurrentUser.mockClear();
  mocks.getPinnedQuestion.mockClear();
  mocks.recordQuestionView.mockClear();
  mocks.checkQuestionView.mockClear();
  mocks.hasActiveSubscription.mockClear();
  mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
  mocks.getPinnedQuestion.mockResolvedValue(null);
  // A subscriber by default, so the existing serve tests run
  // uncapped; the budget tests below switch this off.
  mocks.hasActiveSubscription.mockResolvedValue(true);
  mocks.recordQuestionView.mockResolvedValue({ allowed: true, alreadyViewed: false });
  mocks.checkQuestionView.mockResolvedValue({ allowed: true, alreadyViewed: false });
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

  it("a non-subscriber may open a new question while the budget lasts, and the view is recorded", async () => {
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

  it("a non-subscriber opening an 11th distinct question gets a 402 with needsSubscription — and no stem", async () => {
    const bank = await loadQuestionBank("physics", 1);
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.recordQuestionView.mockResolvedValue({ allowed: false, alreadyViewed: false });
    mocks.getPinnedQuestion.mockResolvedValue({
      id: bank[0].id,
      subject: "physics",
      batch: 1,
      mode: "practice",
      title: "Physics Practice",
      durationMin: null,
    });
    const res = await GET(getRequest("k", "42"));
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
    expect(mocks.recordQuestionView).toHaveBeenCalledWith("user-1", "k", 42);
  });

  it("the budget is checked only after the pin — an unpinned index is a 404, not a 402", async () => {
    mocks.hasActiveSubscription.mockResolvedValue(false);
    const res = await GET(getRequest("k", "0"));
    expect(res.status).toBe(404);
    expect(mocks.recordQuestionView).not.toHaveBeenCalled();
  });

  it("a prefetch serves the stem without recording the view", async () => {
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
    const res = await GET(getRequest("k", "57", "&prefetch=1"));
    expect(res.status).toBe(200);
    const data = (await res.json()) as { question: { id: string } };
    expect(data.question.id).toBe(bank[0].id);
    // The budget was only checked, never recorded: the view is
    // recorded by the display fetch when the student opens it.
    expect(mocks.checkQuestionView).toHaveBeenCalledWith("user-1", "k", 57);
    expect(mocks.recordQuestionView).not.toHaveBeenCalled();
  });

  it("a prefetch of an 11th distinct question is refused with 402 and no stem — and nothing is recorded", async () => {
    const bank = await loadQuestionBank("physics", 1);
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.checkQuestionView.mockResolvedValue({ allowed: false, alreadyViewed: false });
    mocks.getPinnedQuestion.mockResolvedValue({
      id: bank[0].id,
      subject: "physics",
      batch: 1,
      mode: "practice",
      title: "Physics Practice",
      durationMin: null,
    });
    const res = await GET(getRequest("k", "42", "&prefetch=1"));
    expect(res.status).toBe(402);
    const data = (await res.json()) as {
      error: string;
      needsSubscription?: boolean;
      freeViewLimit?: number;
    };
    expect(data.needsSubscription).toBe(true);
    expect(data.freeViewLimit).toBe(10);
    expect(JSON.stringify(data)).not.toContain(bank[0].question);
    expect(mocks.checkQuestionView).toHaveBeenCalledWith("user-1", "k", 42);
    expect(mocks.recordQuestionView).not.toHaveBeenCalled();
  });

  it("a prefetch of a question already viewed is served", async () => {
    const bank = await loadQuestionBank("physics", 1);
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.checkQuestionView.mockResolvedValue({ allowed: true, alreadyViewed: true });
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
    expect(mocks.checkQuestionView).toHaveBeenCalledWith("user-1", "k", 57);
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

  it("a prefetch checks the budget only after the pin — an unpinned index is a 404, not a 402", async () => {
    mocks.hasActiveSubscription.mockResolvedValue(false);
    const res = await GET(getRequest("k", "0", "&prefetch=1"));
    expect(res.status).toBe(404);
    expect(mocks.checkQuestionView).not.toHaveBeenCalled();
    expect(mocks.recordQuestionView).not.toHaveBeenCalled();
  });
});
