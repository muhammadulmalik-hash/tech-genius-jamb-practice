import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const mocks = vi.hoisted(() => ({
  attemptFindUnique: vi.fn(),
  downloadFindUnique: vi.fn(),
  getCurrentUser: vi.fn(),
  hasActiveSubscription: vi.fn(),
  getQuestionBatch: vi.fn(),
  loadAllBanks: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    offlinePackAttempt: { findUnique: mocks.attemptFindUnique },
    offlinePackDownload: { findUnique: mocks.downloadFindUnique },
  },
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: mocks.getCurrentUser,
}));

vi.mock("@/lib/subscription", () => ({
  hasActiveSubscription: mocks.hasActiveSubscription,
  getQuestionBatch: mocks.getQuestionBatch,
}));

vi.mock("@/lib/questions", () => ({
  QUESTION_BATCH_COUNT: 2,
  loadAllBanks: mocks.loadAllBanks,
}));

/** 12 Physics questions, all with correct option 0. */
function fakeBank() {
  return {
    physics: Array.from({ length: 12 }, (_, i) => ({
      id: `phy-${i + 1}`,
      topic: "Mechanics",
      question: `Question phy-${i + 1}?`,
      options: ["A", "B", "C", "D"] as [string, string, string, string],
      answer: 0,
      explanation: `Why phy-${i + 1}.`,
    })),
  };
}

function fakeAttempt(chosen: (number | null)[]) {
  return {
    id: "offline-attempt-1",
    userId: "user-1",
    packDownloadId: "pack-1",
    answers: chosen.map((c, i) => ({ questionId: `phy-${i + 1}`, chosen: c })),
    correct: chosen.filter((c) => c === 0).length,
    total: chosen.length,
  };
}

function fakeDownload() {
  return {
    id: "pack-1",
    userId: "user-1",
    kind: "topic",
    subject: "physics",
    batch: 1,
    topic: "Mechanics",
    questionIds: Array.from({ length: 12 }, (_, i) => `phy-${i + 1}`),
  };
}

function getRequest(id = "offline-attempt-1") {
  return GET(new Request(`http://localhost/api/offline-packs/attempts/${id}`), {
    params: Promise.resolve({ id }),
  });
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockClear();
  mocks.loadAllBanks.mockResolvedValue(fakeBank());
  mocks.getQuestionBatch.mockResolvedValue(1);
  mocks.downloadFindUnique.mockResolvedValue(fakeDownload());
});

describe("GET /api/offline-packs/attempts/[id]", () => {
  it("returns the whole pack to a subscriber, answers aligned", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(true);
    const chosen = [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, null];
    mocks.attemptFindUnique.mockResolvedValue(fakeAttempt(chosen));
    const res = await getRequest();
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      mode: string;
      title: string;
      questions: { id: string; subject: string }[];
      answers: (number | null)[];
      subscribed: boolean;
    };
    expect(data.mode).toBe("practice");
    expect(data.title).toContain("Mechanics");
    expect(data.subscribed).toBe(true);
    expect(data.questions).toHaveLength(12);
    expect(data.questions[0].subject).toBe("physics");
    expect(data.answers).toEqual(chosen);
  });

  it("returns only the free-retry set to a non-subscriber", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(false);
    // Wrong at 1, 2 (inside the first 10 answered) and 11, 12
    // (beyond them) — only the first two may come back.
    const chosen = [1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1];
    mocks.attemptFindUnique.mockResolvedValue(fakeAttempt(chosen));
    const res = await getRequest();
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      questions: { id: string }[];
      answers: (number | null)[];
      subscribed: boolean;
    };
    expect(data.subscribed).toBe(false);
    expect(data.questions.map((q) => q.id)).toEqual(["phy-1", "phy-2"]);
    expect(data.answers).toEqual([1, 1]);
    const body = JSON.stringify(data);
    expect(body).not.toContain("Question phy-11?");
    expect(body).not.toContain("Why phy-12.");
  });

  it("still retries after the download row is deleted, from the saved answers", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-1" });
    mocks.hasActiveSubscription.mockResolvedValue(true);
    mocks.downloadFindUnique.mockResolvedValue(null);
    mocks.attemptFindUnique.mockResolvedValue(fakeAttempt([1, 0, null]));
    const res = await getRequest();
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      title: string;
      questions: { id: string }[];
      answers: (number | null)[];
    };
    expect(data.title).toBe("Offline pack");
    expect(data.questions.map((q) => q.id)).toEqual(["phy-1", "phy-2", "phy-3"]);
    expect(data.answers).toEqual([1, 0, null]);
  });

  it("refuses another student's attempt", async () => {
    mocks.getCurrentUser.mockResolvedValue({ id: "user-2" });
    mocks.attemptFindUnique.mockResolvedValue(fakeAttempt([0]));
    const res = await getRequest();
    expect(res.status).toBe(404);
  });

  it("refuses without sign-in", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    const res = await getRequest();
    expect(res.status).toBe(401);
    expect(mocks.attemptFindUnique).not.toHaveBeenCalled();
  });
});
