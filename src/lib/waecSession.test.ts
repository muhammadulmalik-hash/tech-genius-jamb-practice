import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  WAEC_FREE_TEST_LIMIT,
  WAEC_FREE_VIEW_LIMIT,
  addWaecViewedIndex,
  checkWaecQuestionRun,
  checkWaecQuestionView,
  checkWaecRunBudget,
  checkWaecViewBudget,
  closeWaecSession,
  countWaecFreeTestStarts,
  getOrCreateWaecSession,
  getWaecPinnedQuestion,
  getWaecPinnedQuestions,
  getWaecSession,
  getWaecStoredAnswers,
  getWaecStoredState,
  isWaecSessionClosed,
  parseWaecStoredAnswers,
  parseWaecStoredState,
  parseWaecViewedIndices,
  recordWaecQuestionRun,
  recordWaecQuestionView,
  saveWaecAnswers,
  shuffleWaecQuestionIds,
  waecFreeTestLimitReached,
  waecPinFromRow,
  waecPinFromTest,
  waecSessionKey,
  WAEC_SESSION_TTL_MS,
  type WaecPin,
} from "./waecSession";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
  count: vi.fn(),
  captureMessage: vi.fn(),
}));

vi.mock("@sentry/nextjs", () => ({
  captureMessage: mocks.captureMessage,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    waecSession: {
      findUnique: mocks.findUnique,
      create: mocks.create,
      update: mocks.update,
      updateMany: mocks.updateMany,
      count: mocks.count,
    },
    $transaction: async (fn: (tx: unknown) => unknown) =>
      fn({
        $executeRaw: async () => 1,
        waecSession: {
          findUnique: mocks.findUnique,
          create: mocks.create,
          update: mocks.update,
          updateMany: mocks.updateMany,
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

const NOW = new Date("2026-12-11T04:00:00.000Z");

function makePin(overrides: Partial<WaecPin> = {}): WaecPin {
  return {
    userId: "user-1",
    sessionKey: "waec:mathematics:2024",
    subjectSlug: "mathematics",
    year: 2024,
    questionIds: ["waec-mat-2024-001", "waec-mat-2024-002", "waec-mat-2024-003"],
    timed: false,
    deadline: null,
    durationMin: 33,
    expiresAt: new Date(NOW.getTime() + WAEC_SESSION_TTL_MS),
    ...overrides,
  };
}

function rowFromPin(pin: WaecPin) {
  return {
    userId: pin.userId,
    sessionKey: pin.sessionKey,
    subjectSlug: pin.subjectSlug,
    year: pin.year,
    questionIds: pin.questionIds,
    timed: pin.timed,
    deadline: pin.deadline,
    durationMin: pin.durationMin,
    expiresAt: pin.expiresAt,
  };
}

beforeEach(() => {
  mocks.findUnique.mockReset();
  mocks.create.mockReset();
  mocks.update.mockReset();
  mocks.updateMany.mockReset();
  mocks.count.mockReset();
  mocks.captureMessage.mockReset();
});

describe("waecSessionKey", () => {
  it("names a paper waec:<slug>:<year>", () => {
    expect(waecSessionKey("mathematics", 2024)).toBe("waec:mathematics:2024");
    expect(waecSessionKey("english", 2016)).toBe("waec:english:2016");
  });
});

describe("shuffleWaecQuestionIds", () => {
  it("returns every id exactly once, in a different order", () => {
    const ids = Array.from({ length: 12 }, (_, i) => `q-${i + 1}`);
    const shuffled = shuffleWaecQuestionIds(ids, fixedRandom());
    expect([...shuffled].sort()).toEqual([...ids].sort());
    expect(shuffled).not.toEqual(ids);
    // The paper itself is never reordered.
    expect(ids).toEqual(Array.from({ length: 12 }, (_, i) => `q-${i + 1}`));
  });

  it("is deterministic for the same random sequence, so scoring by id still works", () => {
    const ids = ["a", "b", "c", "d", "e"];
    expect(shuffleWaecQuestionIds(ids, fixedRandom())).toEqual(
      shuffleWaecQuestionIds(ids, fixedRandom()),
    );
  });

  it("leaves a one-question paper alone", () => {
    expect(shuffleWaecQuestionIds(["only"], fixedRandom())).toEqual(["only"]);
    expect(shuffleWaecQuestionIds([], fixedRandom())).toEqual([]);
  });
});

describe("the WAEC view budget (pure)", () => {
  it("allows the first 10 distinct questions, refuses the 11th", () => {
    const viewed = [0, 1, 2, 3, 4, 5, 6, 7, 8];
    expect(checkWaecViewBudget(viewed, 9)).toEqual({ allowed: true, alreadyViewed: false });
    const full = [...viewed, 9];
    expect(checkWaecViewBudget(full, 10)).toEqual({ allowed: false, alreadyViewed: false });
    expect(WAEC_FREE_VIEW_LIMIT).toBe(10);
  });

  it("always allows re-opening a question already viewed, however full the budget is", () => {
    const full = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    expect(checkWaecViewBudget(full, 3)).toEqual({ allowed: true, alreadyViewed: true });
  });

  it("parses stored viewed indices back into shape, dropping junk", () => {
    expect(parseWaecViewedIndices([3, 1, 3, "x", -1, 2.5, null])).toEqual([1, 3]);
    expect(parseWaecViewedIndices("nope")).toEqual([]);
    expect(parseWaecViewedIndices(undefined)).toEqual([]);
  });

  it("records a new view sorted, and leaves a re-open unchanged", () => {
    expect(addWaecViewedIndex([0, 2], 1)).toEqual([0, 1, 2]);
    expect(addWaecViewedIndex([0, 1, 2], 1)).toEqual([0, 1, 2]);
  });
});

describe("waecPinFromTest", () => {
  it("pins a timed test with a deadline of start + duration", () => {
    const pin = waecPinFromTest(
      "user-1",
      "waec:mathematics:2024",
      "mathematics",
      2024,
      ["a", "b"],
      true,
      33,
      NOW,
    );
    expect(pin.timed).toBe(true);
    expect(pin.deadline).toEqual(new Date("2026-12-11T04:33:00.000Z"));
    expect(pin.expiresAt).toEqual(new Date(NOW.getTime() + WAEC_SESSION_TTL_MS));
  });

  it("pins an untimed test with no deadline", () => {
    const pin = waecPinFromTest(
      "user-1",
      "waec:mathematics:2024",
      "mathematics",
      2024,
      ["a", "b"],
      false,
      33,
      NOW,
    );
    expect(pin.timed).toBe(false);
    expect(pin.deadline).toBeNull();
  });
});

describe("waecPinFromRow", () => {
  it("reads a stored pin back into shape", () => {
    expect(waecPinFromRow(rowFromPin(makePin()), NOW)).toEqual(makePin());
  });

  it("rejects an expired pin, duplicate ids, and a timed pin with no deadline", () => {
    const expired = makePin({ expiresAt: new Date(NOW.getTime() - 1000) });
    expect(waecPinFromRow(rowFromPin(expired), NOW)).toBeNull();
    expect(
      waecPinFromRow(rowFromPin(makePin({ questionIds: ["a", "a"] })), NOW),
    ).toBeNull();
    expect(
      waecPinFromRow(
        rowFromPin(makePin({ timed: true, deadline: null })),
        NOW,
      ),
    ).toBeNull();
    expect(
      waecPinFromRow(
        rowFromPin(makePin({ timed: false, deadline: new Date() })),
        NOW,
      ),
    ).toBeNull();
    expect(
      waecPinFromRow(rowFromPin(makePin({ durationMin: 0 })), NOW),
    ).toBeNull();
    expect(waecPinFromRow(rowFromPin(makePin({ questionIds: [] })), NOW)).toBeNull();
  });
});

describe("getWaecSession and getWaecPinnedQuestion", () => {
  it("returns the stored pin, and the question at an index of it", async () => {
    mocks.findUnique.mockResolvedValue(rowFromPin(makePin()));
    const pin = await getWaecSession("user-1", "waec:mathematics:2024", NOW);
    expect(pin).toEqual(makePin());
    mocks.findUnique.mockResolvedValue(rowFromPin(makePin()));
    expect(await getWaecPinnedQuestion("user-1", "waec:mathematics:2024", 1, NOW)).toEqual({
      id: "waec-mat-2024-002",
      subjectSlug: "mathematics",
      year: 2024,
    });
    mocks.findUnique.mockResolvedValue(rowFromPin(makePin()));
    expect(await getWaecPinnedQuestion("user-1", "waec:mathematics:2024", 3, NOW)).toBeNull();
  });

  it("returns null when there is no pin", async () => {
    mocks.findUnique.mockResolvedValue(null);
    expect(await getWaecSession("user-1", "waec:mathematics:2024", NOW)).toBeNull();
    mocks.findUnique.mockResolvedValue(null);
    expect(await getWaecPinnedQuestion("user-1", "waec:mathematics:2024", 0, NOW)).toBeNull();
  });
});

describe("getOrCreateWaecSession", () => {
  it("returns the stored pin without creating when one exists (a resume)", async () => {
    mocks.findUnique.mockResolvedValue(rowFromPin(makePin()));
    const pin = await getOrCreateWaecSession(
      "user-1",
      "waec:mathematics:2024",
      "mathematics",
      2024,
      [...makePin().questionIds].reverse(),
      true,
      33,
      NOW,
      false,
    );
    expect(pin).toEqual(makePin());
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("pins a new test with freeStart true for a non-subscriber, false for a subscriber", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.create.mockResolvedValue({});
    const free = await getOrCreateWaecSession(
      "user-1",
      "waec:mathematics:2024",
      "mathematics",
      2024,
      ["a", "b"],
      false,
      33,
      NOW,
      false,
    );
    expect(free!.questionIds).toEqual(["a", "b"]);
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ freeStart: true }) }),
    );

    mocks.findUnique.mockResolvedValue(null);
    mocks.create.mockClear();
    await getOrCreateWaecSession(
      "user-1",
      "waec:mathematics:2024",
      "mathematics",
      2024,
      ["a", "b"],
      true,
      33,
      NOW,
      true,
    );
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ freeStart: false, timed: true }),
      }),
    );
  });

  it("replaces an expired pin row in place and reports it — never an unstored pin", async () => {
    const expired = makePin({ expiresAt: new Date(NOW.getTime() - 1000) });
    mocks.findUnique.mockResolvedValue(rowFromPin(expired));
    mocks.update.mockResolvedValue(rowFromPin(makePin()));
    const pin = await getOrCreateWaecSession(
      "user-1",
      "waec:mathematics:2024",
      "mathematics",
      2024,
      makePin().questionIds,
      false,
      33,
      NOW,
      false,
    );
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledTimes(1);
    const update = mocks.update.mock.calls[0][0];
    expect(update.data.viewedIndices).toEqual([]);
    expect(update.data.answers).toEqual([]);
    expect(pin).toEqual(makePin());
    expect(mocks.captureMessage).toHaveBeenCalledTimes(1);
    expect(mocks.captureMessage.mock.calls[0][1].extra).toEqual({
      sessionKey: "waec:mathematics:2024",
      expired: true,
      staleQuestionIds: 0,
    });
    // And the question fetch now finds the pin.
    mocks.findUnique.mockResolvedValue(rowFromPin(makePin()));
    expect(
      await getWaecPinnedQuestion("user-1", "waec:mathematics:2024", 0, NOW),
    ).toMatchObject({ id: "waec-mat-2024-001" });
  });

  it("replaces a well-formed pin whose ids are no longer in the paper", async () => {
    const stale = makePin({
      questionIds: ["waec-mat-2024-001", "waec-mat-2024-gone"],
    });
    mocks.findUnique.mockResolvedValue(rowFromPin(stale));
    mocks.update.mockResolvedValue(rowFromPin(makePin()));
    const pin = await getOrCreateWaecSession(
      "user-1",
      "waec:mathematics:2024",
      "mathematics",
      2024,
      makePin().questionIds,
      false,
      33,
      NOW,
      false,
    );
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(pin).toEqual(makePin());
    expect(mocks.captureMessage).toHaveBeenCalledTimes(1);
    expect(mocks.captureMessage.mock.calls[0][1].extra).toEqual({
      sessionKey: "waec:mathematics:2024",
      expired: false,
      staleQuestionIds: 1,
    });
  });

  it("reads back the stored pin when another visit pinned first (unique-key race)", async () => {
    mocks.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(rowFromPin(makePin()));
    mocks.create.mockRejectedValue({ code: "P2002" });
    const pin = await getOrCreateWaecSession(
      "user-1",
      "waec:mathematics:2024",
      "mathematics",
      2024,
      [...makePin().questionIds].reverse(),
      false,
      33,
      NOW,
      false,
    );
    expect(pin).toEqual(makePin());
  });
});

describe("the WAEC view budget (recorded)", () => {
  it("records a new view and returns allowed", async () => {
    mocks.findUnique.mockResolvedValue({ viewedIndices: [0, 2] });
    const decision = await recordWaecQuestionView("user-1", "waec:mathematics:2024", 1);
    expect(decision).toEqual({ allowed: true, alreadyViewed: false });
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { viewedIndices: [0, 1, 2] } }),
    );
  });

  it("does not write on a re-open, and refuses the 11th distinct question without writing", async () => {
    mocks.findUnique.mockResolvedValue({ viewedIndices: [0, 1, 2] });
    expect(await recordWaecQuestionView("user-1", "waec:mathematics:2024", 1)).toEqual({
      allowed: true,
      alreadyViewed: true,
    });
    expect(mocks.update).not.toHaveBeenCalled();

    mocks.findUnique.mockResolvedValue({ viewedIndices: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] });
    expect(await recordWaecQuestionView("user-1", "waec:mathematics:2024", 10)).toEqual({
      allowed: false,
      alreadyViewed: false,
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("returns null when the pin vanished between the read and the write", async () => {
    mocks.findUnique.mockResolvedValue(null);
    expect(await recordWaecQuestionView("user-1", "waec:mathematics:2024", 0)).toBeNull();
    expect(await checkWaecQuestionView("user-1", "waec:mathematics:2024", 0)).toBeNull();
  });
});

describe("checkWaecQuestionView — the prefetch check", () => {
  it("checks the budget without recording anything", async () => {
    mocks.findUnique.mockResolvedValue({ viewedIndices: [0, 1, 2] });
    expect(await checkWaecQuestionView("user-1", "waec:mathematics:2024", 5)).toEqual({
      allowed: true,
      alreadyViewed: false,
    });
    expect(mocks.update).not.toHaveBeenCalled();
    mocks.findUnique.mockResolvedValue({ viewedIndices: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] });
    expect(await checkWaecQuestionView("user-1", "waec:mathematics:2024", 10)).toEqual({
      allowed: false,
      alreadyViewed: false,
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe("the WAEC free-test limit", () => {
  it("counts WaecSession rows flagged freeStart — and only those", async () => {
    mocks.count.mockResolvedValue(4);
    expect(await countWaecFreeTestStarts("user-1")).toBe(4);
    // The WAEC counter reads the WAEC table, never the JAMB
    // one: the mock has no examSession key at all, so any read
    // of it would throw — and the call below proves the query.
    expect(mocks.count).toHaveBeenCalledWith({ where: { userId: "user-1", freeStart: true } });
    expect(WAEC_FREE_TEST_LIMIT).toBe(5);
  });

  it("allows the 5th free WAEC start and refuses the 6th; a subscriber is never refused", async () => {
    mocks.count.mockResolvedValue(4);
    expect(await waecFreeTestLimitReached("user-1", false)).toBe(false);
    mocks.count.mockResolvedValue(5);
    expect(await waecFreeTestLimitReached("user-1", false)).toBe(true);
    mocks.count.mockClear();
    expect(await waecFreeTestLimitReached("user-1", true)).toBe(false);
    expect(mocks.count).not.toHaveBeenCalled();
  });
});

describe("stored WAEC answers (persistence)", () => {
  const ids = ["waec-mat-2024-001", "waec-mat-2024-002", "waec-mat-2024-003"];

  it("parses a stored list back into pinned order, dropping junk", () => {
    expect(
      parseWaecStoredAnswers(
        [
          { id: "waec-mat-2024-002", chosen: "B" },
          { id: "waec-mat-2024-001", chosen: null },
          { id: "waec-mat-2024-003", chosen: "A" },
        ],
        ids,
      ),
    ).toEqual([null, "B", "A"]);
  });

  it("drops unknown ids, duplicate ids and non-string choices, and reads a missing column as empty", () => {
    expect(
      parseWaecStoredAnswers(
        [
          { id: "waec-mat-2024-001", chosen: "B" },
          { id: "waec-mat-2024-001", chosen: "C" },
          { id: "waec-mat-2024-002", chosen: 3 },
          { id: "not-in-this-test", chosen: "A" },
          "junk",
          null,
        ],
        ids,
      ),
    ).toEqual(["B", null, null]);
    // A row pinned before the answers column existed has no
    // stored value at all: it reads back as a fresh test.
    expect(parseWaecStoredAnswers(undefined, ids)).toEqual([null, null, null]);
    expect(parseWaecStoredAnswers("not-a-list", ids)).toEqual([null, null, null]);
  });

  it("reads the { answers, current } object the same way, and a plain list as position 0", () => {
    const stored = {
      answers: [
        { id: "waec-mat-2024-002", chosen: "B" },
        { id: "waec-mat-2024-001", chosen: null },
        { id: "waec-mat-2024-003", chosen: "A" },
      ],
      current: 2,
    };
    expect(parseWaecStoredAnswers(stored, ids)).toEqual([null, "B", "A"]);
    expect(parseWaecStoredState(stored, ids)).toEqual({ answers: [null, "B", "A"], current: 2 });
    // The plain list the first persistence build wrote still
    // reads, with position 0.
    expect(
      parseWaecStoredState(
        [
          { id: "waec-mat-2024-002", chosen: "B" },
          { id: "waec-mat-2024-001", chosen: null },
          { id: "waec-mat-2024-003", chosen: "A" },
        ],
        ids,
      ),
    ).toEqual({ answers: [null, "B", "A"], current: 0 });
  });

  it("reads a missing, non-integer or out-of-range position as 0", () => {
    const answers = [{ id: "waec-mat-2024-001", chosen: "B" }];
    expect(parseWaecStoredState({ answers }, ids)).toEqual({
      answers: ["B", null, null],
      current: 0,
    });
    expect(parseWaecStoredState({ answers, current: 3 }, ids)).toEqual({
      answers: ["B", null, null],
      current: 0,
    });
    expect(parseWaecStoredState({ answers, current: -1 }, ids)).toEqual({
      answers: ["B", null, null],
      current: 0,
    });
    expect(parseWaecStoredState({ answers, current: 1.5 }, ids)).toEqual({
      answers: ["B", null, null],
      current: 0,
    });
    expect(parseWaecStoredState({ answers, current: "1" }, ids)).toEqual({
      answers: ["B", null, null],
      current: 0,
    });
    expect(parseWaecStoredState({ answers: "not-a-list", current: 1 }, ids)).toEqual({
      answers: [null, null, null],
      current: 0,
    });
  });

  it("reads the stored answers for a test, or all unanswered when there is no pin", async () => {
    mocks.findUnique.mockResolvedValue({
      answers: [
        { id: "waec-mat-2024-003", chosen: "D" },
        { id: "waec-mat-2024-001", chosen: "A" },
      ],
    });
    expect(await getWaecStoredAnswers("user-1", "waec:mathematics:2024", ids)).toEqual([
      "A",
      null,
      "D",
    ]);
    mocks.findUnique.mockResolvedValue(null);
    expect(await getWaecStoredAnswers("user-1", "waec:mathematics:2024", ids)).toEqual([
      null,
      null,
      null,
    ]);
    // A pre-migration row has no answers value: same as fresh.
    mocks.findUnique.mockResolvedValue({});
    expect(await getWaecStoredAnswers("user-1", "waec:mathematics:2024", ids)).toEqual([
      null,
      null,
      null,
    ]);
  });

  it("reads the stored position with the answers, or 0 for a plain list", async () => {
    mocks.findUnique.mockResolvedValue({
      answers: {
        answers: [
          { id: "waec-mat-2024-003", chosen: "D" },
          { id: "waec-mat-2024-001", chosen: "A" },
        ],
        current: 2,
      },
    });
    expect(await getWaecStoredState("user-1", "waec:mathematics:2024", ids)).toEqual({
      answers: ["A", null, "D"],
      current: 2,
    });
    // A row written before the position build holds a plain
    // list: the answers still read, at position 0.
    mocks.findUnique.mockResolvedValue({
      answers: [{ id: "waec-mat-2024-001", chosen: "A" }],
    });
    expect(await getWaecStoredState("user-1", "waec:mathematics:2024", ids)).toEqual({
      answers: ["A", null, null],
      current: 0,
    });
    mocks.findUnique.mockResolvedValue(null);
    expect(await getWaecStoredState("user-1", "waec:mathematics:2024", ids)).toEqual({
      answers: [null, null, null],
      current: 0,
    });
  });

  it("stores the full answers list with the position, and reports false when the pin is gone", async () => {
    const answers = [
      { id: "waec-mat-2024-001", chosen: "A" },
      { id: "waec-mat-2024-002", chosen: null },
      { id: "waec-mat-2024-003", chosen: "D" },
    ];
    mocks.updateMany.mockResolvedValue({ count: 1 });
    expect(await saveWaecAnswers("user-1", "waec:mathematics:2024", answers)).toBe(true);
    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: "user-1", sessionKey: "waec:mathematics:2024" }),
        data: { answers: { answers, current: 0 } },
      }),
    );
    expect(
      await saveWaecAnswers("user-1", "waec:mathematics:2024", answers, 2),
    ).toBe(true);
    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: "user-1", sessionKey: "waec:mathematics:2024" }),
        data: { answers: { answers, current: 2 } },
      }),
    );
    mocks.updateMany.mockResolvedValue({ count: 0 });
    expect(await saveWaecAnswers("user-1", "waec:mathematics:2024", answers)).toBe(false);
  });
});

describe("the WAEC run budget", () => {
  it("decides in request order and never allows a stem past the remaining budget", () => {
    // Eight viewed, so two new stems may be sent: 8 and 9 are
    // allowed, 10 and 11 are past the budget; 0 was already
    // viewed and costs nothing; the repeated 8 is decided once.
    expect(checkWaecRunBudget([0, 1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 0, 8, 11])).toEqual([
      { index: 8, allowed: true, alreadyViewed: false },
      { index: 9, allowed: true, alreadyViewed: false },
      { index: 10, allowed: false, alreadyViewed: false },
      { index: 0, allowed: true, alreadyViewed: true },
      { index: 8, allowed: true, alreadyViewed: false },
      { index: 11, allowed: false, alreadyViewed: false },
    ]);
  });

  it("allows a fresh run of 10 and refuses the 11th new stem in the same run", () => {
    const decisions = checkWaecRunBudget([], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(decisions.filter((d) => d.allowed)).toHaveLength(10);
    expect(decisions[10]).toEqual({ index: 10, allowed: false, alreadyViewed: false });
  });

  it("checks a run without recording anything, and returns null when the pin is gone", async () => {
    mocks.findUnique.mockResolvedValue({ viewedIndices: [0, 1, 2, 3, 4, 5, 6, 7] });
    expect(await checkWaecQuestionRun("user-1", "waec:mathematics:2024", [8, 9, 10])).toEqual([
      { index: 8, allowed: true, alreadyViewed: false },
      { index: 9, allowed: true, alreadyViewed: false },
      { index: 10, allowed: false, alreadyViewed: false },
    ]);
    expect(mocks.update).not.toHaveBeenCalled();
    mocks.findUnique.mockResolvedValue(null);
    expect(await checkWaecQuestionRun("user-1", "waec:mathematics:2024", [0])).toBeNull();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("resolves a run against the pin in request order, whole or not at all", async () => {
    mocks.findUnique.mockResolvedValue(rowFromPin(makePin()));
    expect(
      await getWaecPinnedQuestions("user-1", "waec:mathematics:2024", [2, 0, 2], NOW),
    ).toEqual({
      subjectSlug: "mathematics",
      year: 2024,
      questions: [
        { index: 2, id: "waec-mat-2024-003" },
        { index: 0, id: "waec-mat-2024-001" },
        { index: 2, id: "waec-mat-2024-003" },
      ],
    });
    mocks.findUnique.mockResolvedValue(rowFromPin(makePin()));
    expect(
      await getWaecPinnedQuestions("user-1", "waec:mathematics:2024", [0, 3], NOW),
    ).toBeNull();
    mocks.findUnique.mockResolvedValue(null);
    expect(
      await getWaecPinnedQuestions("user-1", "waec:mathematics:2024", [0], NOW),
    ).toBeNull();
  });
});

describe("closeWaecSession — submission ends the attempt", () => {
  it("expires the pin and marks it submitted, so it never resumes", async () => {
    const pin = makePin();
    mocks.findUnique.mockResolvedValue({
      ...rowFromPin(pin),
      answers: { answers: [{ id: pin.questionIds[0], chosen: "A" }], current: 0 },
    });
    mocks.updateMany.mockResolvedValue({ count: 1 });
    expect(await closeWaecSession("user-1", pin.sessionKey, NOW)).toBe(true);
    const call = mocks.updateMany.mock.calls[0][0];
    expect(call.data.expiresAt).toEqual(NOW);
    expect(isWaecSessionClosed(call.data.answers)).toBe(true);
    // The closed row reads back as no pin.
    mocks.findUnique.mockResolvedValue({
      ...rowFromPin(pin),
      expiresAt: NOW,
      answers: call.data.answers,
    });
    expect(await getWaecSession("user-1", pin.sessionKey, NOW)).toBeNull();
  });

  it("replacing a closed session with a fresh attempt raises no Sentry warning", async () => {
    const pin = makePin();
    mocks.findUnique.mockResolvedValue({
      ...rowFromPin(pin),
      expiresAt: NOW,
      answers: { answers: [], current: 0, submitted: true },
    });
    mocks.update.mockResolvedValue(rowFromPin(pin));
    const fresh = await getOrCreateWaecSession(
      "user-1",
      pin.sessionKey,
      "mathematics",
      2024,
      pin.questionIds,
      false,
      33,
      NOW,
      true,
    );
    expect(fresh!.questionIds).toEqual(pin.questionIds);
    expect(mocks.update).toHaveBeenCalled();
    expect(mocks.captureMessage).not.toHaveBeenCalled();
  });
});

describe("free-start guard + run recording", () => {
  it("refuses a new WAEC free start at the limit", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.count.mockResolvedValue(5);
    const pin = await getOrCreateWaecSession("user-1", "waec:physics:2024", "physics", 2024, ["a","b"], false, 33, NOW, false);
    expect(pin).toBeNull();
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("records served run stems as viewed so the next run cannot pass again", async () => {
    mocks.findUnique.mockResolvedValue({ viewedIndices: [] });
    mocks.update.mockResolvedValue({});
    const decisions = await recordWaecQuestionRun("user-1", "k", [0,1,2,3,4,5,6,7,8,9,10]);
    expect(decisions!.filter((d) => d.allowed)).toHaveLength(10);
    expect(decisions![10].allowed).toBe(false);
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { viewedIndices: [0,1,2,3,4,5,6,7,8,9] },
    }));
  });
});
