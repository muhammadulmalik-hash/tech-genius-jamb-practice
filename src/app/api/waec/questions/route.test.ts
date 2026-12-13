import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { loadWaecPaper } from "@/lib/waec";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getWaecPinnedQuestion: vi.fn(),
  getWaecPinnedQuestions: vi.fn(),
  recordWaecQuestionView: vi.fn(),
  checkWaecQuestionView: vi.fn(),
  recordWaecQuestionRun: vi.fn(),
  hasActiveSubscription: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {},
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: mocks.getCurrentUser,
}));

vi.mock("@/lib/waecSession", () => ({
  getWaecPinnedQuestion: mocks.getWaecPinnedQuestion,
  getWaecPinnedQuestions: mocks.getWaecPinnedQuestions,
  recordWaecQuestionView: mocks.recordWaecQuestionView,
  checkWaecQuestionView: mocks.checkWaecQuestionView,
  recordWaecQuestionRun: mocks.recordWaecQuestionRun,
  WAEC_FREE_VIEW_LIMIT: 10,
}));

vi.mock("@/lib/subscription", () => ({
  hasActiveSubscription: mocks.hasActiveSubscription,
}));

function getRequest(sessionKey: string, index: string, extra = ""): Request {
  return new Request(
    `http://localhost/api/waec/questions?sessionKey=${encodeURIComponent(sessionKey)}&index=${index}${extra}`,
    { method: "GET" },
  );
}

function getRunRequest(sessionKey: string, indices: string, extra = ""): Request {
  return new Request(
    `http://localhost/api/waec/questions?sessionKey=${encodeURIComponent(sessionKey)}&indices=${indices}${extra}`,
    { method: "GET" },
  );
}

beforeEach(() => {
  mocks.getCurrentUser.mockClear();
  mocks.getWaecPinnedQuestion.mockClear();
  mocks.getWaecPinnedQuestions.mockClear();
  mocks.recordWaecQuestionView.mockClear();
  mocks.checkWaecQuestionView.mockClear();
  mocks.recordWaecQuestionRun.mockClear();
  mocks.hasActiveSubscription.mockClear();
  mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
  mocks.getWaecPinnedQuestion.mockResolvedValue(null);
  mocks.getWaecPinnedQuestions.mockResolvedValue(null);
  // A subscriber by default, so the existing serve tests run
  // uncapped; the budget tests below switch this off.
  mocks.hasActiveSubscription.mockResolvedValue(true);
  mocks.recordWaecQuestionView.mockResolvedValue({ allowed: true, alreadyViewed: false });
  mocks.checkWaecQuestionView.mockResolvedValue({ allowed: true, alreadyViewed: false });
  mocks.recordWaecQuestionRun.mockResolvedValue([]);
});

describe("GET /api/waec/questions", () => {
  it("serves one pinned question — the stem only, never the answer or solution", async () => {
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    const first = paper.questions[0];
    mocks.getWaecPinnedQuestion.mockResolvedValue({
      id: first.id,
      subjectSlug: "mathematics",
      year: 2024,
    });
    const res = await GET(getRequest("waec:mathematics:2024", "0"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    const data = (await res.json()) as {
      question: {
        id: string;
        stem: string;
        options: { letter: string; text: string }[];
        correct?: string;
        solution?: string;
      };
    };
    expect(data.question.id).toBe(first.id);
    expect(data.question.stem).toBe(first.stem);
    expect(data.question.options.map((o) => o.letter)).toEqual(["A", "B", "C", "D"]);
    expect(data.question).not.toHaveProperty("correct");
    expect(data.question).not.toHaveProperty("solution");
    // One question, not the paper: nothing else from the bank
    // is in the response at all.
    const json = JSON.stringify(data);
    for (const q of paper.questions.slice(1, 6)) expect(json).not.toContain(q.stem);
    expect(mocks.getWaecPinnedQuestion).toHaveBeenCalledWith(
      "user-1",
      "waec:mathematics:2024",
      0,
    );
  });

  it("serves a different question for a different index of the same pinned test", async () => {
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    mocks.getWaecPinnedQuestion.mockImplementation(
      async (_userId: string, _key: string, index: number) => ({
        id: paper.questions[index].id,
        subjectSlug: "mathematics",
        year: 2024,
      }),
    );
    const res0 = await GET(getRequest("k", "0"));
    const res1 = await GET(getRequest("k", "1"));
    const q0 = ((await res0.json()) as { question: { id: string } }).question;
    const q1 = ((await res1.json()) as { question: { id: string } }).question;
    expect(q0.id).toBe(paper.questions[0].id);
    expect(q1.id).toBe(paper.questions[1].id);
  });

  it("serves a subscriber without any budget check", async () => {
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    mocks.getWaecPinnedQuestion.mockResolvedValue({
      id: paper.questions[0].id,
      subjectSlug: "mathematics",
      year: 2024,
    });
    const res = await GET(getRequest("k", "0"));
    expect(res.status).toBe(200);
    expect(mocks.recordWaecQuestionView).not.toHaveBeenCalled();
    expect(mocks.checkWaecQuestionView).not.toHaveBeenCalled();
  });

  it("records the view on a non-subscriber display fetch", async () => {
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.getWaecPinnedQuestion.mockResolvedValue({
      id: paper.questions[0].id,
      subjectSlug: "mathematics",
      year: 2024,
    });
    const res = await GET(getRequest("k", "0"));
    expect(res.status).toBe(200);
    expect(mocks.recordWaecQuestionView).toHaveBeenCalledWith("user-1", "k", 0);
    expect(mocks.checkWaecQuestionView).not.toHaveBeenCalled();
  });

  it("refuses a non-subscriber's 11th distinct question with 402 and no stem", async () => {
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.recordWaecQuestionView.mockResolvedValue({ allowed: false, alreadyViewed: false });
    mocks.getWaecPinnedQuestion.mockResolvedValue({
      id: paper.questions[10].id,
      subjectSlug: "mathematics",
      year: 2024,
    });
    const res = await GET(getRequest("k", "10"));
    expect(res.status).toBe(402);
    const data = (await res.json()) as {
      error: string;
      needsSubscription?: boolean;
      freeViewLimit?: number;
    };
    expect(data.needsSubscription).toBe(true);
    expect(data.freeViewLimit).toBe(10);
    expect(JSON.stringify(data)).not.toContain(paper.questions[10].stem);
  });

  it("a prefetch serves the stem without recording the view", async () => {
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.getWaecPinnedQuestion.mockResolvedValue({
      id: paper.questions[0].id,
      subjectSlug: "mathematics",
      year: 2024,
    });
    const res = await GET(getRequest("k", "1", "&prefetch=1"));
    expect(res.status).toBe(200);
    const data = (await res.json()) as { question: { id: string } };
    expect(data.question.id).toBe(paper.questions[0].id);
    // The budget was only checked, never recorded: the view is
    // recorded by the display fetch when the student opens it.
    expect(mocks.checkWaecQuestionView).toHaveBeenCalledWith("user-1", "k", 1);
    expect(mocks.recordWaecQuestionView).not.toHaveBeenCalled();
  });

  it("a prefetch of an 11th distinct question is refused with 402 and no stem — and nothing is recorded", async () => {
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.checkWaecQuestionView.mockResolvedValue({ allowed: false, alreadyViewed: false });
    mocks.getWaecPinnedQuestion.mockResolvedValue({
      id: paper.questions[10].id,
      subjectSlug: "mathematics",
      year: 2024,
    });
    const res = await GET(getRequest("k", "10", "&prefetch=1"));
    expect(res.status).toBe(402);
    const data = (await res.json()) as {
      error: string;
      needsSubscription?: boolean;
      freeViewLimit?: number;
    };
    expect(data.needsSubscription).toBe(true);
    expect(data.freeViewLimit).toBe(10);
    expect(JSON.stringify(data)).not.toContain(paper.questions[10].stem);
    expect(mocks.checkWaecQuestionView).toHaveBeenCalledWith("user-1", "k", 10);
    expect(mocks.recordWaecQuestionView).not.toHaveBeenCalled();
  });

  it("a prefetch of a question already viewed is served", async () => {
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.checkWaecQuestionView.mockResolvedValue({ allowed: true, alreadyViewed: true });
    mocks.getWaecPinnedQuestion.mockResolvedValue({
      id: paper.questions[0].id,
      subjectSlug: "mathematics",
      year: 2024,
    });
    const res = await GET(getRequest("k", "1", "&prefetch=1"));
    expect(res.status).toBe(200);
    expect(mocks.checkWaecQuestionView).toHaveBeenCalledWith("user-1", "k", 1);
    expect(mocks.recordWaecQuestionView).not.toHaveBeenCalled();
  });

  it("a prefetch for a subscriber is served without any budget check", async () => {
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    mocks.getWaecPinnedQuestion.mockResolvedValue({
      id: paper.questions[0].id,
      subjectSlug: "mathematics",
      year: 2024,
    });
    const res = await GET(getRequest("k", "1", "&prefetch=1"));
    expect(res.status).toBe(200);
    expect(mocks.checkWaecQuestionView).not.toHaveBeenCalled();
    expect(mocks.recordWaecQuestionView).not.toHaveBeenCalled();
  });

  it("returns 404 when there is no pin, and 401 when signed out", async () => {
    const res = await GET(getRequest("k", "0"));
    expect(res.status).toBe(404);
    expect(mocks.recordWaecQuestionView).not.toHaveBeenCalled();
    expect(mocks.checkWaecQuestionView).not.toHaveBeenCalled();

    mocks.getCurrentUser.mockResolvedValue(null);
    expect((await GET(getRequest("k", "0"))).status).toBe(401);
  });

  it("returns 400 for a bad index or an id parameter", async () => {
    expect((await GET(getRequest("k", ""))).status).toBe(400);
    expect((await GET(getRequest("k", "-1"))).status).toBe(400);
    expect((await GET(getRequest("k", "1.5"))).status).toBe(400);
    const withId = new Request(
      "http://localhost/api/waec/questions?sessionKey=k&index=0&id=waec-mat-2024-001",
      { method: "GET" },
    );
    expect((await GET(withId)).status).toBe(400);
  });
  it("serves a subscriber a full run in one response, with no budget check and nothing recorded", async () => {
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    mocks.getWaecPinnedQuestions.mockResolvedValue({
      subjectSlug: "mathematics",
      year: 2024,
      questions: [0, 1, 2].map((index) => ({ index, id: paper.questions[index].id })),
    });
    const res = await GET(getRunRequest("waec:mathematics:2024", "0,1,2"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    const data = (await res.json()) as {
      questions: {
        index: number;
        refused?: boolean;
        question?: { id: string; stem: string; correct?: string; solution?: string };
      }[];
    };
    expect(data.questions.map((q) => q.index)).toEqual([0, 1, 2]);
    expect(data.questions.map((q) => q.question?.id)).toEqual(
      paper.questions.slice(0, 3).map((q) => q.id),
    );
    for (const entry of data.questions) {
      expect(entry.refused).toBeUndefined();
      expect(entry.question).not.toHaveProperty("correct");
      expect(entry.question).not.toHaveProperty("solution");
    }
    expect(mocks.getWaecPinnedQuestions).toHaveBeenCalledWith(
      "user-1",
      "waec:mathematics:2024",
      [0, 1, 2],
    );
    expect(mocks.recordWaecQuestionRun).not.toHaveBeenCalled();
    expect(mocks.recordWaecQuestionView).not.toHaveBeenCalled();
    expect(mocks.checkWaecQuestionView).not.toHaveBeenCalled();
  });

  it("withholds run stems past a non-subscriber's remaining budget as refused entries, recording nothing", async () => {
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.getWaecPinnedQuestions.mockResolvedValue({
      subjectSlug: "mathematics",
      year: 2024,
      questions: [8, 9, 10, 11].map((index) => ({ index, id: paper.questions[index].id })),
    });
    // Two views remain: indices 8 and 9 may be sent, 10 and 11
    // are past the budget and must carry no stem at all.
    mocks.recordWaecQuestionRun.mockResolvedValue([
      { index: 8, allowed: true, alreadyViewed: false },
      { index: 9, allowed: true, alreadyViewed: false },
      { index: 10, allowed: false, alreadyViewed: false },
      { index: 11, allowed: false, alreadyViewed: false },
    ]);
    const res = await GET(getRunRequest("k", "8,9,10,11"));
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      questions: { index: number; refused?: boolean; question?: { stem: string } }[];
    };
    expect(data.questions[0].question?.stem).toBe(paper.questions[8].stem);
    expect(data.questions[1].question?.stem).toBe(paper.questions[9].stem);
    expect(data.questions[2]).toEqual({ index: 10, refused: true });
    expect(data.questions[3]).toEqual({ index: 11, refused: true });
    const json = JSON.stringify(data);
    expect(json).not.toContain(paper.questions[10].stem);
    expect(json).not.toContain(paper.questions[11].stem);
    expect(mocks.recordWaecQuestionRun).toHaveBeenCalledWith("user-1", "k", [8, 9, 10, 11]);
    // A run records no views: the display fetch records each
    // stem's view when the student opens it.
    expect(mocks.recordWaecQuestionView).not.toHaveBeenCalled();
    expect(mocks.checkWaecQuestionView).not.toHaveBeenCalled();
  });

  it("serves a repeated index in a run twice from one budget decision", async () => {
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.getWaecPinnedQuestions.mockResolvedValue({
      subjectSlug: "mathematics",
      year: 2024,
      questions: [
        { index: 0, id: paper.questions[0].id },
        { index: 0, id: paper.questions[0].id },
      ],
    });
    mocks.recordWaecQuestionRun.mockResolvedValue([
      { index: 0, allowed: true, alreadyViewed: false },
      { index: 0, allowed: true, alreadyViewed: false },
    ]);
    const res = await GET(getRunRequest("k", "0,0"));
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      questions: { index: number; question?: { id: string } }[];
    };
    expect(data.questions.map((q) => q.question?.id)).toEqual([
      paper.questions[0].id,
      paper.questions[0].id,
    ]);
    expect(mocks.recordWaecQuestionView).not.toHaveBeenCalled();
  });

  it("returns 404 for a run with no pin or an index outside it, and when the pin vanishes mid-check", async () => {
    expect((await GET(getRunRequest("k", "0,1,2"))).status).toBe(404);
    expect(mocks.recordWaecQuestionRun).not.toHaveBeenCalled();

    const paper = (await loadWaecPaper("mathematics", 2024))!;
    mocks.hasActiveSubscription.mockResolvedValue(false);
    mocks.getWaecPinnedQuestions.mockResolvedValue({
      subjectSlug: "mathematics",
      year: 2024,
      questions: [{ index: 0, id: paper.questions[0].id }],
    });
    mocks.recordWaecQuestionRun.mockResolvedValue(null);
    expect((await GET(getRunRequest("k", "0"))).status).toBe(404);
    expect(mocks.recordWaecQuestionView).not.toHaveBeenCalled();
  });

  it("returns 400 for bad run indices, index+indices together, or an id parameter", async () => {
    expect((await GET(getRunRequest("k", ""))).status).toBe(400);
    expect((await GET(getRunRequest("k", "0,,1"))).status).toBe(400);
    expect((await GET(getRunRequest("k", "-1,0"))).status).toBe(400);
    expect((await GET(getRunRequest("k", "0,1.5"))).status).toBe(400);
    const tooLong = Array.from({ length: 21 }, (_, i) => i).join(",");
    expect((await GET(getRunRequest("k", tooLong))).status).toBe(400);
    expect((await GET(getRunRequest("k", "0,1", "&index=0"))).status).toBe(400);
    const withId = new Request(
      "http://localhost/api/waec/questions?sessionKey=k&indices=0,1&id=waec-mat-2024-001",
      { method: "GET" },
    );
    expect((await GET(withId)).status).toBe(400);
    expect(mocks.getWaecPinnedQuestions).not.toHaveBeenCalled();
  });

});
