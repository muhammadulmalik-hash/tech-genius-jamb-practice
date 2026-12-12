import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addViewedIndex,
  checkQuestionRun,
  checkQuestionView,
  checkRunBudget,
  checkViewBudget,
  FREE_VIEW_LIMIT,
  getExamPin,
  getOrCreateExamPin,
  getPinnedQuestion,
  getPinnedQuestions,
  parseViewedIndices,
  pinFromExam,
  pinFromRow,
  pinStaleQuestionIds,
  pinToShell,
  recordQuestionView,
  EXAM_SESSION_TTL_MS,
  type ExamPin,
} from "./examSession";
import {
  assembleMockAvailable,
  assemblePractice,
  type AssembledExam,
  type SubjectSlug,
} from "./jamb";
import { loadAllBanks, loadQuestionBank } from "./questions";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  count: vi.fn(),
  captureMessage: vi.fn(),
}));

vi.mock("@sentry/nextjs", () => ({
  captureMessage: mocks.captureMessage,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    examSession: {
      findUnique: mocks.findUnique,
      create: mocks.create,
      update: mocks.update,
      count: mocks.count,
    },
    $transaction: async (fn: (tx: unknown) => unknown) =>
      fn({
        $executeRaw: async () => 1,
        examSession: {
          findUnique: mocks.findUnique,
          create: mocks.create,
          update: mocks.update,
          count: mocks.count,
        },
      }),
  },
}));

function fixedRandom(): () => number {
  let n = 0;
  const seq = [0.11, 0.73, 0.29, 0.58, 0.94, 0.37, 0.62, 0.05, 0.81, 0.44];
  return () => seq[n++ % seq.length];
}

function makeExam(): AssembledExam {
  const q = (id: string, subject: SubjectSlug) => ({
    id,
    topic: "Topic",
    question: `Question ${id}?`,
    options: ["A", "B", "C", "D"] as [string, string, string, string],
    answer: 0,
    subject,
  });
  return {
    mode: "mock",
    title: "JAMB Mock Exam",
    durationMin: 120,
    sections: [
      { subject: "english", questions: [q("eng-1", "english"), q("eng-2", "english")] },
      { subject: "physics", questions: [q("phy-1", "physics")] },
    ],
    questions: [q("eng-1", "english"), q("eng-2", "english"), q("phy-1", "physics")],
  };
}

function rowFromPin(pin: ExamPin) {
  return {
    userId: pin.userId,
    sessionKey: pin.sessionKey,
    mode: pin.mode,
    title: pin.title,
    durationMin: pin.durationMin,
    subjects: pin.subjects,
    sections: pin.sections,
    batch: pin.batch,
    expiresAt: pin.expiresAt,
  };
}

const NOW = new Date("2026-12-07T12:00:00Z");

beforeEach(() => {
  mocks.findUnique.mockClear();
  mocks.create.mockClear();
  mocks.update.mockClear();
  mocks.captureMessage.mockClear();
  mocks.count.mockClear();
  mocks.count.mockResolvedValue(0);
  mocks.findUnique.mockResolvedValue(null);
  mocks.create.mockResolvedValue({ id: "pin-1" });
  mocks.update.mockResolvedValue({ id: "pin-1" });
});

describe("pinFromExam", () => {
  it("records the batch and the exact ordered ids — nothing else", () => {
    const exam = makeExam();
    const pin = pinFromExam("user-1", "mock:english,physics:shuffle=1:batch=2:group=3", exam, 2, NOW);
    expect(pin!.batch).toBe(2);
    expect(pin.mode).toBe("mock");
    expect(pin.subjects).toEqual(["english", "physics"]);
    expect(pin.sections).toEqual([
      { subject: "english", questionIds: ["eng-1", "eng-2"] },
      { subject: "physics", questionIds: ["phy-1"] },
    ]);
    expect(pin.expiresAt.getTime()).toBe(NOW.getTime() + EXAM_SESSION_TTL_MS);
    // The pin holds ids only — no stem, no option, no answer.
    expect(JSON.stringify(pin)).not.toContain("Question eng-1?");
    expect(JSON.stringify(pin)).not.toContain("answer");
  });

  it("turns into a shell with the same ids in the same order", () => {
    const pin = pinFromExam("user-1", "k", makeExam(), 1, NOW);
    expect(pinToShell(pin!).questionIds).toEqual(["eng-1", "eng-2", "phy-1"]);
  });
});

describe("pinFromRow", () => {
  it("reads a stored pin back", () => {
    const pin = pinFromExam("user-1", "k", makeExam(), 2, NOW);
    expect(pinFromRow(rowFromPin(pin), NOW)).toEqual(pin);
  });

  it("rejects an expired pin", () => {
    const pin = pinFromExam("user-1", "k", makeExam(), 1, NOW);
    const expired = { ...rowFromPin(pin), expiresAt: new Date(NOW.getTime() - 1000) };
    expect(pinFromRow(expired, NOW)).toBeNull();
  });

  it("rejects a row whose subjects do not match its sections", () => {
    const pin = pinFromExam("user-1", "k", makeExam(), 1, NOW);
    const wrong = { ...rowFromPin(pin), subjects: ["physics", "english"] };
    expect(pinFromRow(wrong, NOW)).toBeNull();
  });

  it("rejects a row with a duplicated id or a bad batch", () => {
    const pin = pinFromExam("user-1", "k", makeExam(), 1, NOW);
    const dup = {
      ...rowFromPin(pin),
      sections: [
        { subject: "english", questionIds: ["eng-1", "eng-1"] },
        { subject: "physics", questionIds: ["phy-1"] },
      ],
    };
    expect(pinFromRow(dup, NOW)).toBeNull();
    expect(pinFromRow({ ...rowFromPin(pin), batch: 0 }, NOW)).toBeNull();
  });
});

describe("getOrCreateExamPin — the pin, not a re-assembly", () => {
  it("creates and stores the pin on the first visit", async () => {
    const exam = makeExam();
    const pin = await getOrCreateExamPin("user-1", "k", exam, 2, NOW);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    const data = mocks.create.mock.calls[0][0].data as Record<string, unknown>;
    expect(data.userId).toBe("user-1");
    expect(data.sessionKey).toBe("k");
    expect(data.batch).toBe(2);
    expect(data.sections).toEqual([
      { subject: "english", questionIds: ["eng-1", "eng-2"] },
      { subject: "physics", questionIds: ["phy-1"] },
    ]);
    expect(pin!.batch).toBe(2);
    expect(pinToShell(pin!).questionIds).toEqual(["eng-1", "eng-2", "phy-1"]);
  });

  it("records whether the start was free", async () => {
    const exam = makeExam();
    await getOrCreateExamPin("user-1", "k", exam, 2, NOW);
    expect((mocks.create.mock.calls[0][0].data as Record<string, unknown>).freeStart).toBe(
      true,
    );
    mocks.create.mockClear();
    await getOrCreateExamPin("user-1", "k2", exam, 2, NOW, true);
    expect((mocks.create.mock.calls[0][0].data as Record<string, unknown>).freeStart).toBe(
      false,
    );
  });

  it("reuses the stored pin on a later visit, even when the assembly would draw differently", async () => {
    const first = makeExam();
    const stored = pinFromExam("user-1", "k", first, 2, NOW);
    mocks.findUnique.mockResolvedValue(rowFromPin(stored));
    // A different exam — different order, different ids — for
    // the same test: the pin must win, so the student gets the
    // first exam back, not a fresh draw.
    const second = makeExam();
    second.sections[0].questions = second.sections[0].questions.slice().reverse();
    second.questions = [second.questions[1], second.questions[0], second.questions[2]];
    const pin = await getOrCreateExamPin("user-1", "k", second, 2, NOW);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(pinToShell(pin!).questionIds).toEqual(["eng-1", "eng-2", "phy-1"]);
    expect(pin!.batch).toBe(2);
  });

  it("replaces an expired pin row in place — the shell served is the pin the endpoint reads", async () => {
    // The stuck-account bug: the expired row still holds the
    // unique key, so creating beside it failed and the
    // in-memory pin was served — every stem fetch then 404'd.
    const stored = pinFromExam("user-1", "k", makeExam(), 1, NOW);
    mocks.findUnique.mockResolvedValue({
      ...rowFromPin(stored),
      expiresAt: new Date(NOW.getTime() - 1000),
    });
    const expected = pinFromExam("user-1", "k", makeExam(), 1, NOW);
    mocks.update.mockResolvedValue(rowFromPin(expected));
    const pin = await getOrCreateExamPin("user-1", "k", makeExam(), 1, NOW);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledTimes(1);
    const update = mocks.update.mock.calls[0][0];
    expect(update.where).toEqual({
      userId_sessionKey: { userId: "user-1", sessionKey: "k" },
    });
    expect(update.data.viewedIndices).toEqual([]);
    expect(update.data.expiresAt.getTime()).toBe(NOW.getTime() + EXAM_SESSION_TTL_MS);
    expect(pin).toEqual(expected);
    // Reported, so a stuck account is never silent again.
    expect(mocks.captureMessage).toHaveBeenCalledTimes(1);
    expect(mocks.captureMessage.mock.calls[0][1].extra).toEqual({
      sessionKey: "k",
      expired: true,
      staleQuestionIds: 0,
    });
    // And the question fetch now finds the pin.
    mocks.findUnique.mockResolvedValue(rowFromPin(expected));
    expect(await getPinnedQuestion("user-1", "k", 0, NOW)).toMatchObject({
      id: "eng-1",
    });
  });

  it("replaces an invalid pin row in place and reports it as not expired", async () => {
    const stored = pinFromExam("user-1", "k", makeExam(), 1, NOW);
    mocks.findUnique.mockResolvedValue({
      ...rowFromPin(stored),
      subjects: ["physics", "english"],
    });
    const expected = pinFromExam("user-1", "k", makeExam(), 1, NOW);
    mocks.update.mockResolvedValue(rowFromPin(expected));
    const pin = await getOrCreateExamPin("user-1", "k", makeExam(), 1, NOW);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(pin).toEqual(expected);
    expect(mocks.captureMessage).toHaveBeenCalledTimes(1);
    expect(mocks.captureMessage.mock.calls[0][1].extra.expired).toBe(false);
  });

  it("replaces a well-formed pin whose ids no longer exist in the bank", async () => {
    // The stuck Mock Q1 bug: the pin is unexpired and valid,
    // but the bank was rebuilt after it was written, so its
    // ids are gone and every stem fetch 404s at the
    // found-check. It must be replaced like an expired row.
    const stored = pinFromExam("user-1", "k", makeExam(), 1, NOW);
    mocks.findUnique.mockResolvedValue(rowFromPin(stored));
    const expected = pinFromExam("user-1", "k", makeExam(), 1, NOW);
    mocks.update.mockResolvedValue(rowFromPin(expected));
    const validQuestionIds = {
      english: new Set(["eng-1", "eng-2"]),
      physics: new Set(["phy-999"]),
    };
    expect(pinStaleQuestionIds(stored, validQuestionIds)).toEqual(["phy-1"]);
    const pin = await getOrCreateExamPin("user-1", "k", makeExam(), 1, NOW, false, {
      validQuestionIds,
    });
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(pin).toEqual(expected);
    expect(mocks.captureMessage).toHaveBeenCalledTimes(1);
    expect(mocks.captureMessage.mock.calls[0][1].extra).toEqual({
      sessionKey: "k",
      expired: false,
      staleQuestionIds: 1,
    });
  });

  it("reuses a stored pin when every id still exists in the bank", async () => {
    const stored = pinFromExam("user-1", "k", makeExam(), 1, NOW);
    mocks.findUnique.mockResolvedValue(rowFromPin(stored));
    const pin = await getOrCreateExamPin("user-1", "k", makeExam(), 1, NOW, false, {
      validQuestionIds: {
        english: new Set(["eng-1", "eng-2", "eng-3"]),
        physics: new Set(["phy-1"]),
      },
    });
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(pin).toEqual(stored);
  });

  it("two visits racing to pin the same test both get the one row that lands first", async () => {
    const stored = pinFromExam("user-1", "k", makeExam(), 1, NOW);
    const p2002 = Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
    mocks.create.mockRejectedValueOnce(p2002);
    mocks.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(rowFromPin(stored));
    const pin = await getOrCreateExamPin("user-1", "k", makeExam(), 1, NOW);
    expect(pinToShell(pin!).questionIds).toEqual(["eng-1", "eng-2", "phy-1"]);
  });
});

describe("getExamPin", () => {
  it("returns null when nothing is pinned", async () => {
    expect(await getExamPin("user-1", "missing", NOW)).toBeNull();
    expect(mocks.findUnique).toHaveBeenCalledWith({
      where: { userId_sessionKey: { userId: "user-1", sessionKey: "missing" } },
    });
  });

  it("retries once when the connection dies, then returns the pin", async () => {
    const stored = pinFromExam("user-1", "k", makeExam(), 2, NOW);
    const deadConnection = Object.assign(
      new Error("08P01: server conn crashed? (FATAL)"),
      { code: "P1017" },
    );
    mocks.findUnique
      .mockRejectedValueOnce(deadConnection)
      .mockResolvedValueOnce(rowFromPin(stored));
    expect(await getExamPin("user-1", "k", NOW)).toEqual(stored);
    expect(mocks.findUnique).toHaveBeenCalledTimes(2);
  });

  it("does not retry a non-connection error", async () => {
    mocks.findUnique.mockRejectedValueOnce(
      Object.assign(new Error("record not found"), { code: "P2025" }),
    );
    await expect(getExamPin("user-1", "k", NOW)).rejects.toThrow("record not found");
    expect(mocks.findUnique).toHaveBeenCalledTimes(1);
  });
});

describe("getPinnedQuestion", () => {
  it("serves the question at an index of the pinned exam, and nothing outside it", async () => {
    const stored = pinFromExam("user-1", "k", makeExam(), 2, NOW);
    mocks.findUnique.mockResolvedValue(rowFromPin(stored));
    expect(await getPinnedQuestion("user-1", "k", 0, NOW)).toEqual({
      id: "eng-1",
      subject: "english",
      batch: 2,
      mode: "mock",
      title: "JAMB Mock Exam",
      durationMin: 120,
    });
    expect(await getPinnedQuestion("user-1", "k", 2, NOW)).toMatchObject({
      id: "phy-1",
      subject: "physics",
    });
    // Outside the exam: the third question is the last one.
    expect(await getPinnedQuestion("user-1", "k", 3, NOW)).toBeNull();
    expect(await getPinnedQuestion("user-1", "k", -1, NOW)).toBeNull();
    expect(await getPinnedQuestion("user-1", "k", 1.5, NOW)).toBeNull();
  });

  it("returns null when there is no pin at all", async () => {
    expect(await getPinnedQuestion("user-1", "k", 0, NOW)).toBeNull();
  });
});

describe("pinning a real mock and a real practice session", () => {  it("a mock keeps the same batch, group and shuffled order across fetches", async () => {
    const banks = await loadAllBanks(2);
    const exam = assembleMockAvailable(
      ["mathematics", "physics", "chemistry"],
      banks,
      true,
      fixedRandom(),
      5,
    );
    const pin = pinFromExam("user-1", "mock:english,mathematics,physics,chemistry:shuffle=1:batch=2:group=5", exam, 2, NOW);
    // Batch 2, group 5: every pinned id is a batch-2 question
    // from group 5 — the pin records the draw, it does not
    // re-draw it.
    const byId = new Map<string, { group?: number }>();
    for (const slug of ["english", "mathematics", "physics", "chemistry"] as const) {
      for (const q of banks[slug]) byId.set(q.id, q);
    }
    for (const id of pinToShell(pin!).questionIds) {
      expect(byId.get(id)?.group).toBe(5);
    }
    expect(pinToShell(pin!).questionIds).toEqual(exam.questions.map((q) => q.id));
    expect(pinToShell(pin!).questionIds).toHaveLength(180);
  });

  it("a practice session keeps the same batch and shuffled order across fetches", async () => {
    const bank = await loadQuestionBank("chemistry", 2);
    const exam = assemblePractice("chemistry", bank, { count: 40, shuffle: true }, fixedRandom());
    const pin = pinFromExam("user-1", "practice:chemistry:count=40:timed=0:shuffle=1:batch=2", exam, 2, NOW);
    const ids = new Set(bank.map((q) => q.id));
    expect(pinToShell(pin!).questionIds).toHaveLength(40);
    expect(pinToShell(pin!).questionIds.every((id) => ids.has(id))).toBe(true);
    expect(pinToShell(pin!).questionIds).toEqual(exam.questions.map((q) => q.id));
  });
});

describe("the free-user view budget — 10 distinct questions per test", () => {
  it("the limit is 10, matching the 10 free answers", () => {
    expect(FREE_VIEW_LIMIT).toBe(10);
  });

  it("parseViewedIndices keeps only non-negative integer indices, deduped and sorted", () => {
    expect(parseViewedIndices([3, 1, 3, 0])).toEqual([0, 1, 3]);
    expect(parseViewedIndices([])).toEqual([]);
    expect(parseViewedIndices(null)).toEqual([]);
    expect(parseViewedIndices("not a list")).toEqual([]);
    // Junk in the stored list is dropped, never trusted.
    expect(parseViewedIndices([2, -1, 1.5, "4", null, 0])).toEqual([0, 2]);
  });

  it("checkViewBudget allows the first 10 distinct indices, in any order", () => {
    // The budget is counted in the indices the student actually
    // opens — display order — so a high index is as free as a
    // low one: stored index 0 is almost never shown first.
    expect(checkViewBudget([], 57)).toEqual({ allowed: true, alreadyViewed: false });
    expect(checkViewBudget([57, 3, 120], 9)).toEqual({ allowed: true, alreadyViewed: false });
    expect(checkViewBudget([0, 1, 2, 3, 4, 5, 6, 7, 8], 179)).toEqual({
      allowed: true,
      alreadyViewed: false,
    });
  });

  it("checkViewBudget refuses an 11th distinct index", () => {
    const ten = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    expect(checkViewBudget(ten, 10)).toEqual({ allowed: false, alreadyViewed: false });
    // A scattered 10 — the student opened questions all over
    // the exam — is just as full.
    expect(checkViewBudget([179, 42, 7, 100, 3, 88, 12, 55, 160, 1], 2)).toEqual({
      allowed: false,
      alreadyViewed: false,
    });
  });

  it("checkViewBudget always allows re-opening a question already viewed", () => {
    const ten = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    expect(checkViewBudget(ten, 0)).toEqual({ allowed: true, alreadyViewed: true });
    expect(checkViewBudget(ten, 9)).toEqual({ allowed: true, alreadyViewed: true });
    expect(checkViewBudget([57], 57)).toEqual({ allowed: true, alreadyViewed: true });
  });

  it("addViewedIndex records a new view and leaves a re-open unchanged", () => {
    expect(addViewedIndex([3, 1], 9)).toEqual([1, 3, 9]);
    expect(addViewedIndex([1, 3, 9], 3)).toEqual([1, 3, 9]);
    expect(addViewedIndex([], 57)).toEqual([57]);
  });
});

describe("recordQuestionView — the budget, persisted on the pin", () => {
  function storedRow(viewedIndices: unknown) {
    return { viewedIndices };
  }

  it("records the first view on the row and allows it", async () => {
    mocks.findUnique.mockResolvedValue(storedRow([]));
    const decision = await recordQuestionView("user-1", "k", 57);
    expect(decision).toEqual({ allowed: true, alreadyViewed: false });
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.update).toHaveBeenCalledWith({
      where: { userId_sessionKey: { userId: "user-1", sessionKey: "k" } },
      data: { viewedIndices: [57] },
    });
  });

  it("records each distinct view until the budget is full, then refuses without writing", async () => {
    // Nine viewed, one more allowed — the 10th.
    mocks.findUnique.mockResolvedValue(storedRow([0, 1, 2, 3, 4, 5, 6, 7, 8]));
    expect(await recordQuestionView("user-1", "k", 179)).toEqual({
      allowed: true,
      alreadyViewed: false,
    });
    expect(mocks.update).toHaveBeenCalledWith({
      where: { userId_sessionKey: { userId: "user-1", sessionKey: "k" } },
      data: { viewedIndices: [0, 1, 2, 3, 4, 5, 6, 7, 8, 179] },
    });
    mocks.update.mockClear();
    // Ten viewed: an 11th distinct index is refused, and the
    // row is not written — the refusal is the whole point.
    mocks.findUnique.mockResolvedValue(storedRow([0, 1, 2, 3, 4, 5, 6, 7, 8, 179]));
    expect(await recordQuestionView("user-1", "k", 42)).toEqual({
      allowed: false,
      alreadyViewed: false,
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("a re-open is allowed and never writes", async () => {
    mocks.findUnique.mockResolvedValue(storedRow([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
    expect(await recordQuestionView("user-1", "k", 9)).toEqual({
      allowed: true,
      alreadyViewed: true,
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("returns null when there is no pin for the test", async () => {
    mocks.findUnique.mockResolvedValue(null);
    expect(await recordQuestionView("user-1", "k", 0)).toBeNull();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("returns null for a bad index and never writes", async () => {
    mocks.findUnique.mockResolvedValue(storedRow([]));
    expect(await recordQuestionView("user-1", "k", -1)).toBeNull();
    expect(await recordQuestionView("user-1", "k", 1.5)).toBeNull();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe("checkQuestionView — the prefetch check: read-only, never a view", () => {
  function storedRow(viewedIndices: unknown) {
    return { viewedIndices };
  }

  it("allows a new question while the budget lasts and writes nothing", async () => {
    mocks.findUnique.mockResolvedValue(storedRow([0, 1, 2]));
    const decision = await checkQuestionView("user-1", "k", 57);
    expect(decision).toEqual({ allowed: true, alreadyViewed: false });
    expect(mocks.findUnique).toHaveBeenCalledWith({
      where: { userId_sessionKey: { userId: "user-1", sessionKey: "k" } },
      select: { viewedIndices: true },
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("refuses an 11th distinct question and writes nothing", async () => {
    mocks.findUnique.mockResolvedValue(storedRow([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
    expect(await checkQuestionView("user-1", "k", 42)).toEqual({
      allowed: false,
      alreadyViewed: false,
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("always allows a re-open and writes nothing", async () => {
    mocks.findUnique.mockResolvedValue(storedRow([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
    expect(await checkQuestionView("user-1", "k", 9)).toEqual({
      allowed: true,
      alreadyViewed: true,
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("returns null when there is no pin for the test", async () => {
    mocks.findUnique.mockResolvedValue(null);
    expect(await checkQuestionView("user-1", "k", 0)).toBeNull();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("returns null for a bad index and never writes", async () => {
    mocks.findUnique.mockResolvedValue(storedRow([]));
    expect(await checkQuestionView("user-1", "k", -1)).toBeNull();
    expect(await checkQuestionView("user-1", "k", 1.5)).toBeNull();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe("checkRunBudget — a run never carries a stem past the budget", () => {
  it("allows a whole run while the budget covers it", () => {
    expect(checkRunBudget([], [0, 1, 2, 3])).toEqual([
      { index: 0, allowed: true, alreadyViewed: false },
      { index: 1, allowed: true, alreadyViewed: false },
      { index: 2, allowed: true, alreadyViewed: false },
      { index: 3, allowed: true, alreadyViewed: false },
    ]);
  });

  it("withholds the stems past the remaining budget, in request order", () => {
    // Eight viewed, two of budget left: the run's first two
    // new stems are allowed, the rest are refused — the run
    // response never carries an 11th stem.
    const decisions = checkRunBudget([0, 1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11]);
    expect(decisions).toEqual([
      { index: 8, allowed: true, alreadyViewed: false },
      { index: 9, allowed: true, alreadyViewed: false },
      { index: 10, allowed: false, alreadyViewed: false },
      { index: 11, allowed: false, alreadyViewed: false },
    ]);
  });

  it("already-viewed stems in a run cost nothing, however full the budget is", () => {
    const ten = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    expect(checkRunBudget(ten, [9, 10, 0])).toEqual([
      { index: 9, allowed: true, alreadyViewed: true },
      { index: 10, allowed: false, alreadyViewed: false },
      { index: 0, allowed: true, alreadyViewed: true },
    ]);
  });

  it("a repeated index in one run is charged once, never twice", () => {
    // Nine viewed, one of budget left: the same new index
    // twice in the run is allowed both times on the one
    // charge, and the next new index is refused.
    expect(checkRunBudget([0, 1, 2, 3, 4, 5, 6, 7, 8], [20, 20, 21])).toEqual([
      { index: 20, allowed: true, alreadyViewed: false },
      { index: 20, allowed: true, alreadyViewed: false },
      { index: 21, allowed: false, alreadyViewed: false },
    ]);
  });
});

describe("checkQuestionRun — the run check: read-only, never a view", () => {
  function storedRow(viewedIndices: unknown) {
    return { viewedIndices };
  }

  it("decides the whole run in one read and writes nothing", async () => {
    mocks.findUnique.mockResolvedValue(storedRow([0, 1, 2, 3, 4, 5, 6, 7]));
    const decisions = await checkQuestionRun("user-1", "k", [8, 9, 10]);
    expect(decisions).toEqual([
      { index: 8, allowed: true, alreadyViewed: false },
      { index: 9, allowed: true, alreadyViewed: false },
      { index: 10, allowed: false, alreadyViewed: false },
    ]);
    expect(mocks.findUnique).toHaveBeenCalledTimes(1);
    expect(mocks.findUnique).toHaveBeenCalledWith({
      where: { userId_sessionKey: { userId: "user-1", sessionKey: "k" } },
      select: { viewedIndices: true },
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("returns null when there is no pin for the test", async () => {
    mocks.findUnique.mockResolvedValue(null);
    expect(await checkQuestionRun("user-1", "k", [0, 1])).toBeNull();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("returns null for a bad index and never writes", async () => {
    mocks.findUnique.mockResolvedValue(storedRow([]));
    expect(await checkQuestionRun("user-1", "k", [0, -1])).toBeNull();
    expect(await checkQuestionRun("user-1", "k", [1.5])).toBeNull();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe("getPinnedQuestions — a run resolved against the pin", () => {
  it("resolves every index of the run, across sections, in request order", async () => {
    const pin = pinFromExam("user-1", "k", makeExam(), 1, NOW);
    mocks.findUnique.mockResolvedValue(rowFromPin(pin));
    const run = await getPinnedQuestions("user-1", "k", [2, 0, 1], NOW);
    expect(run).toEqual({
      batch: 1,
      mode: "mock",
      title: "JAMB Mock Exam",
      durationMin: 120,
      questions: [
        { index: 2, id: "phy-1", subject: "physics" },
        { index: 0, id: "eng-1", subject: "english" },
        { index: 1, id: "eng-2", subject: "english" },
      ],
    });
  });

  it("returns null when any index is outside the pinned exam — the run is whole or nothing", async () => {
    const pin = pinFromExam("user-1", "k", makeExam(), 1, NOW);
    mocks.findUnique.mockResolvedValue(rowFromPin(pin));
    expect(await getPinnedQuestions("user-1", "k", [0, 3], NOW)).toBeNull();
    expect(await getPinnedQuestions("user-1", "k", [-1], NOW)).toBeNull();
  });

  it("returns null when there is no pin at all", async () => {
    mocks.findUnique.mockResolvedValue(null);
    expect(await getPinnedQuestions("user-1", "k", [0, 1], NOW)).toBeNull();
  });
});

describe("free-start guard", () => {
  it("refuses a new free start at the limit, creating nothing", async () => {
    mocks.count.mockResolvedValue(5);
    const pin = await getOrCreateExamPin("user-1", "new-key", makeExam(), 1, NOW);
    expect(pin).toBeNull();
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("subscriber is never refused by the guard", async () => {
    mocks.count.mockResolvedValue(99);
    const pin = await getOrCreateExamPin("user-1", "new-key", makeExam(), 1, NOW, true);
    expect(pin).not.toBeNull();
    expect(mocks.create).toHaveBeenCalled();
  });
});
