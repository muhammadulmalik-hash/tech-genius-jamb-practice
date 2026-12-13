import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { loadWaecPaper } from "@/lib/waec";

// Viewing is free: a non-subscriber may open or jump to any
// question in their pinned paper. The view-recording and
// subscription mocks stay in place so every test below can
// prove the route never records a view, never checks a view
// budget, and never gates a stem on subscription — the
// subscribe prompt belongs to answering an 11th question,
// not to looking at one.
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
  WAEC_FREE_ANSWERS: 10,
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

/** No view recorded, no budget checked, no subscription gate. */
function expectNoViewRecording() {
  expect(mocks.recordWaecQuestionView).not.toHaveBeenCalled();
  expect(mocks.checkWaecQuestionView).not.toHaveBeenCalled();
  expect(mocks.recordWaecQuestionRun).not.toHaveBeenCalled();
  expect(mocks.hasActiveSubscription).not.toHaveBeenCalled();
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
  // A non-subscriber by default: viewing is free for them too,
  // so no test needs a subscription to be served a stem.
  mocks.hasActiveSubscription.mockResolvedValue(false);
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
    expectNoViewRecording();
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

  it("serves a non-subscriber any index they jump to, recording nothing", async () => {
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    mocks.getWaecPinnedQuestion.mockImplementation(
      async (_userId: string, _key: string, index: number) => ({
        id: paper.questions[index].id,
        subjectSlug: "mathematics",
        year: 2024,
      }),
    );
    // Jump straight to the end of the paper, back to the
    // middle, then to the start — every stem is served.
    for (const index of [49, 25, 10, 0]) {
      const res = await GET(getRequest("k", String(index)));
      expect(res.status).toBe(200);
      const data = (await res.json()) as {
        question: { id: string; stem: string };
        needsSubscription?: boolean;
      };
      expect(data.question.id).toBe(paper.questions[index].id);
      expect(data.question.stem).toBe(paper.questions[index].stem);
      expect(data.needsSubscription).toBeUndefined();
    }
    expectNoViewRecording();
  });

  it("serves a non-subscriber's 11th distinct question — and every one after it", async () => {
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    mocks.getWaecPinnedQuestion.mockImplementation(
      async (_userId: string, _key: string, index: number) => ({
        id: paper.questions[index].id,
        subjectSlug: "mathematics",
        year: 2024,
      }),
    );
    // Open more than 10 distinct questions one by one: none
    // is refused, however many came before it.
    for (let index = 0; index < 15; index += 1) {
      const res = await GET(getRequest("k", String(index)));
      expect(res.status).toBe(200);
      const data = (await res.json()) as { question: { stem: string } };
      expect(data.question.stem).toBe(paper.questions[index].stem);
    }
    expectNoViewRecording();
  });

  it("a prefetch serves the stem without recording or checking anything", async () => {
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    mocks.getWaecPinnedQuestion.mockResolvedValue({
      id: paper.questions[1].id,
      subjectSlug: "mathematics",
      year: 2024,
    });
    const res = await GET(getRequest("k", "1", "&prefetch=1"));
    expect(res.status).toBe(200);
    const data = (await res.json()) as { question: { id: string } };
    expect(data.question.id).toBe(paper.questions[1].id);
    expectNoViewRecording();
  });

  it("a prefetch of any index — 11th, last — is served to a non-subscriber", async () => {
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    mocks.getWaecPinnedQuestion.mockImplementation(
      async (_userId: string, _key: string, index: number) => ({
        id: paper.questions[index].id,
        subjectSlug: "mathematics",
        year: 2024,
      }),
    );
    for (const index of [10, 49]) {
      const res = await GET(getRequest("k", String(index), "&prefetch=1"));
      expect(res.status).toBe(200);
      const data = (await res.json()) as {
        question: { id: string; stem: string };
        needsSubscription?: boolean;
      };
      expect(data.question.id).toBe(paper.questions[index].id);
      expect(data.question.stem).toBe(paper.questions[index].stem);
      expect(data.needsSubscription).toBeUndefined();
    }
    expectNoViewRecording();
  });

  it("returns 404 when there is no pin, and 401 when signed out", async () => {
    const res = await GET(getRequest("k", "0"));
    expect(res.status).toBe(404);
    expectNoViewRecording();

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

  it("serves a full run in one response, with nothing recorded", async () => {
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
    expectNoViewRecording();
  });

  it("serves a non-subscriber a run from anywhere in the paper, whole", async () => {
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    // A run well past the old free-10 line, plus a jump back:
    // every stem comes back, none refused, nothing recorded.
    const indices = [40, 41, 49, 10, 11];
    mocks.getWaecPinnedQuestions.mockResolvedValue({
      subjectSlug: "mathematics",
      year: 2024,
      questions: indices.map((index) => ({ index, id: paper.questions[index].id })),
    });
    const res = await GET(getRunRequest("k", indices.join(",")));
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      questions: {
        index: number;
        refused?: boolean;
        question?: { id: string; stem: string };
      }[];
    };
    expect(data.questions.map((q) => q.index)).toEqual(indices);
    for (const [position, index] of indices.entries()) {
      expect(data.questions[position].refused).toBeUndefined();
      expect(data.questions[position].question?.id).toBe(paper.questions[index].id);
      expect(data.questions[position].question?.stem).toBe(paper.questions[index].stem);
    }
    expect(mocks.getWaecPinnedQuestions).toHaveBeenCalledWith("user-1", "k", indices);
    expectNoViewRecording();
  });

  it("serves a repeated index in a run twice", async () => {
    const paper = (await loadWaecPaper("mathematics", 2024))!;
    mocks.getWaecPinnedQuestions.mockResolvedValue({
      subjectSlug: "mathematics",
      year: 2024,
      questions: [
        { index: 30, id: paper.questions[30].id },
        { index: 30, id: paper.questions[30].id },
      ],
    });
    const res = await GET(getRunRequest("k", "30,30"));
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      questions: { index: number; question?: { id: string } }[];
    };
    expect(data.questions.map((q) => q.question?.id)).toEqual([
      paper.questions[30].id,
      paper.questions[30].id,
    ]);
    expectNoViewRecording();
  });

  it("returns 404 for a run with no pin or an index outside it", async () => {
    expect((await GET(getRunRequest("k", "0,1,2"))).status).toBe(404);
    expectNoViewRecording();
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
