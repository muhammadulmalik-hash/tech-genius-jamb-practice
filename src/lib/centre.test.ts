import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addMemberByEmail,
  createCentre,
  getCentreDashboard,
  hashJoinCode,
  joinCentreByCode,
  rankCohortLeaderboard,
  removeMember,
  rotateJoinCode,
  shapeCohortDashboard,
} from "./centre";
import type { ProgressInputs } from "./progressData";

const mocks = vi.hoisted(() => ({
  centreCreate: vi.fn(),
  centreFindMany: vi.fn(),
  centreFindFirst: vi.fn(),
  centreFindUnique: vi.fn(),
  centreUpdateMany: vi.fn(),
  memberUpsert: vi.fn(),
  memberUpdateMany: vi.fn(),
  memberFindMany: vi.fn(),
  memberFindUnique: vi.fn(),
  seatFindMany: vi.fn(),
  seatUpdateMany: vi.fn(),
  subscriptionFindFirst: vi.fn(),
  subscriptionCreate: vi.fn(),
  transaction: vi.fn(async (ops: unknown[]) => { for (const op of ops) await op; return []; }),
  userUpdate: vi.fn(),
  userFindUnique: vi.fn(),
  attemptFindMany: vi.fn(),
  activityFindMany: vi.fn(),
  waecFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    centre: {
      create: mocks.centreCreate,
      findMany: mocks.centreFindMany,
      findFirst: mocks.centreFindFirst,
      findUnique: mocks.centreFindUnique,
      updateMany: mocks.centreUpdateMany,
    },
    centreMember: {
      upsert: mocks.memberUpsert,
      updateMany: mocks.memberUpdateMany,
      findMany: mocks.memberFindMany,
      findUnique: mocks.memberFindUnique,
    },
    centreSeat: { findMany: mocks.seatFindMany, updateMany: mocks.seatUpdateMany },
    subscription: { findFirst: mocks.subscriptionFindFirst, create: mocks.subscriptionCreate },
    $transaction: mocks.transaction,
    user: { update: mocks.userUpdate, findUnique: mocks.userFindUnique },
    attempt: { findMany: mocks.attemptFindMany },
    studyActivity: { findMany: mocks.activityFindMany },
    waecSession: { findMany: mocks.waecFindMany },
  },
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));

const NOW = new Date("2026-12-12T12:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  mocks.attemptFindMany.mockResolvedValue([]);
  mocks.activityFindMany.mockResolvedValue([]);
  mocks.waecFindMany.mockResolvedValue([]);
  mocks.memberFindUnique.mockResolvedValue(null);
  mocks.centreFindUnique.mockResolvedValue({ seatsLocked: false });
  mocks.seatFindMany.mockResolvedValue([]);
  mocks.subscriptionFindFirst.mockResolvedValue(null);
});

describe("createCentre", () => {
  it("stores the join code for the dashboard, its hash for lookup, and marks role=centre", async () => {
    mocks.centreCreate.mockResolvedValue({ id: "centre-1", name: "Elite Pen" });
    const result = await createCentre("owner-1", "Elite Pen");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.joinCode).toMatch(/^[A-Z2-9]{8}$/);
    const stored = mocks.centreCreate.mock.calls[0][0].data;
    expect(stored.joinCodeHash).toBe(hashJoinCode(result.value.joinCode));
    expect(stored.joinCode).toBe(result.value.joinCode);
    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: "owner-1" },
      data: { role: "centre" },
    });
  });

  it("rejects a blank name", async () => {
    await expect(createCentre("owner-1", " ")).resolves.toEqual({
      ok: false,
      error: "invalid-name",
    });
    expect(mocks.centreCreate).not.toHaveBeenCalled();
  });
});

describe("joinCentreByCode", () => {
  it("unknown code joins nothing", async () => {
    mocks.centreFindUnique.mockResolvedValue(null);
    await expect(joinCentreByCode("student-1", "ZZZZZZZZ")).resolves.toEqual({
      ok: false,
      error: "centre-not-found",
    });
    expect(mocks.memberUpsert).not.toHaveBeenCalled();
  });

  it("student joins; code lookup is by hash, case-insensitive", async () => {
    mocks.centreFindUnique.mockResolvedValue({
      id: "centre-1",
      name: "Elite Pen",
      ownerId: "owner-1",
    });
    const result = await joinCentreByCode("student-1", "k7mp2qx4");
    expect(result.ok).toBe(true);
    expect(mocks.centreFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { joinCodeHash: hashJoinCode("K7MP2QX4") } }),
    );
    expect(mocks.memberUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: { centreId: "centre-1", userId: "student-1", joinedVia: "join-code" },
      }),
    );
  });

  it("the owner entering their own code does not become a member", async () => {
    mocks.centreFindUnique.mockResolvedValue({
      id: "centre-1",
      name: "Elite Pen",
      ownerId: "owner-1",
    });
    await joinCentreByCode("owner-1", "K7MP2QX4");
    expect(mocks.memberUpsert).not.toHaveBeenCalled();
  });
});

describe("owner-only operations", () => {
  it("add by email: non-owner is refused before any lookup", async () => {
    mocks.centreFindFirst.mockResolvedValue(null);
    await expect(addMemberByEmail("intruder", "centre-1", "a@b.com")).resolves.toEqual({
      ok: false,
      error: "not-owner",
    });
    expect(mocks.userFindUnique).not.toHaveBeenCalled();
    expect(mocks.memberUpsert).not.toHaveBeenCalled();
  });

  it("add by email: unknown student, then known student (gmail-normalised)", async () => {
    mocks.centreFindFirst.mockResolvedValue({ id: "centre-1" });
    mocks.userFindUnique.mockResolvedValue(null);
    await expect(addMemberByEmail("owner-1", "centre-1", "nobody@gmail.com")).resolves.toEqual({
      ok: false,
      error: "student-not-found",
    });

    mocks.userFindUnique.mockResolvedValue({ id: "student-1", name: "Adaeze" });
    const result = await addMemberByEmail("owner-1", "centre-1", "Ada.Eze+tag@gmail.com");
    expect(result).toEqual({ ok: true, value: { studentName: "Adaeze", seatGranted: false, seatEndsAt: null } });
    expect(mocks.userFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { email: "adaeze@gmail.com" } }),
    );
  });

  it("remove and rotate are owner-only", async () => {
    mocks.centreFindFirst.mockResolvedValue(null);
    await expect(removeMember("intruder", "centre-1", "student-1", NOW)).resolves.toEqual({
      ok: false,
      error: "not-owner",
    });
    mocks.centreUpdateMany.mockResolvedValue({ count: 0 });
    await expect(rotateJoinCode("intruder", "centre-1")).resolves.toEqual({
      ok: false,
      error: "not-owner",
    });
  });

  it("dashboard is owner-only", async () => {
    mocks.centreFindFirst.mockResolvedValue(null);
    await expect(getCentreDashboard("intruder", "centre-1", NOW)).resolves.toEqual({
      ok: false,
      error: "not-owner",
    });
    expect(mocks.memberFindMany).not.toHaveBeenCalled();
  });
});

describe("shapeCohortDashboard privacy + aggregates", () => {
  it("aggregates only: no answers, questions, emails or password hashes", () => {
    const inputs = new Map<string, ProgressInputs>([
      [
        "student-1",
        {
          attempts: [
            {
              mode: "mock",
              title: "Mock",
              totalScore: 248,
              totalPossible: 400,
              correct: 10,
              total: 40,
              breakdown: [],
              answers: Array.from({ length: 40 }, () => 1),
              questions: Array.from({ length: 40 }, () => ({
                topic: "Ecology",
                subject: "biology",
                answer: 0,
                question: "SECRET STEM",
                explanation: "SECRET",
              })),
              createdAt: new Date("2026-12-11T12:00:00Z"),
            },
          ],
          extraSessions: [{ kind: "drill", answeredCount: 10, at: NOW }],
        },
      ],
      ["student-2", { attempts: [], extraSessions: [] }],
    ]);
    const dashboard = shapeCohortDashboard(
      { id: "centre-1", name: "Elite Pen", joinCode: "K7MP2QX4" },
      [
        { id: "student-1", name: "Adaeze" },
        { id: "student-2", name: "Bello" },
      ],
      inputs,
      NOW,
    );
    expect(dashboard.joinCode).toBe("K7MP2QX4");
    expect(dashboard.memberCount).toBe(2);
    expect(dashboard.activeLast7Days).toBe(1);
    expect(dashboard.totalSessionsLast7Days).toBe(2);
    expect(dashboard.cohortWeakTopics[0]).toEqual({
      topic: "Ecology",
      subject: "biology",
      attempted: 40,
      correct: 0,
      accuracyPct: 0,
    });
    expect(Object.keys(dashboard.members[0]).sort()).toEqual(
      [
        "currentStreak",
        "lastActiveAt",
        "name",
        "projectedDelta",
        "projectedLatest",
        "seatActive",
        "seatEndsAt",
        "sessionsLast28Days",
        "sessionsLast7Days",
        "studentId",
      ].sort(),
    );
    const serialised = JSON.stringify(dashboard);
    expect(serialised).not.toContain("SECRET");
    expect(serialised).not.toContain("@");
    expect(serialised).not.toContain("password");
  });

  it("owner dashboard loads members and aggregates end to end", async () => {
    mocks.centreFindFirst.mockResolvedValue({ id: "centre-1", name: "Elite Pen" });
    mocks.memberFindMany.mockResolvedValue([
      { user: { id: "student-1", name: "Adaeze" } },
    ]);
    // Member select must never pull email/passwordHash.
    const result = await getCentreDashboard("owner-1", "centre-1", NOW);
    expect(result.ok).toBe(true);
    const select = mocks.memberFindMany.mock.calls[0][0].select;
    expect(JSON.stringify(select)).not.toContain("email");
    expect(JSON.stringify(select)).not.toContain("passwordHash");
  });
});

describe("centre seats", () => {
  it("joining consumes an available seat and grants 90 days", async () => {
    const { consumeCentreSeat } = await import("./centre");
    mocks.memberFindUnique.mockResolvedValue({ seatEndsAt: null });
    mocks.seatFindMany.mockResolvedValue([{ id: "seat-1" }]);
    mocks.seatUpdateMany.mockResolvedValue({ count: 1 });
    mocks.subscriptionFindFirst.mockResolvedValue(null);
    const result = await consumeCentreSeat("centre-1", "student-1", NOW);
    expect(result.seatGranted).toBe(true);
    expect(result.seatEndsAt).toEqual(new Date(NOW.getTime() + 90 * 24 * 60 * 60 * 1000));
    expect(mocks.subscriptionCreate).toHaveBeenCalledWith({
      data: { userId: "student-1", startsAt: NOW, endsAt: result.seatEndsAt },
    });
  });

  it("no available seat grants nothing; a running seat is not consumed twice", async () => {
    const { consumeCentreSeat } = await import("./centre");
    mocks.memberFindUnique.mockResolvedValue({ seatEndsAt: null });
    mocks.seatFindMany.mockResolvedValue([]);
    await expect(consumeCentreSeat("centre-1", "student-1", NOW)).resolves.toEqual({
      seatGranted: false,
      seatEndsAt: null,
    });
    const running = new Date(NOW.getTime() + 30 * 24 * 60 * 60 * 1000);
    mocks.memberFindUnique.mockResolvedValue({ seatEndsAt: running });
    await expect(consumeCentreSeat("centre-1", "student-1", NOW)).resolves.toEqual({
      seatGranted: true,
      seatEndsAt: running,
    });
    expect(mocks.seatUpdateMany).not.toHaveBeenCalled();
  });

  it("dashboard seat counts: total, used, available", async () => {
    const { centreSeatCounts } = await import("./centre");
    mocks.seatFindMany.mockResolvedValue([
      { assignedUserId: "a", expiresAt: new Date(NOW.getTime() + 1000) },
      { assignedUserId: "b", expiresAt: new Date(NOW.getTime() - 1000) },
      { assignedUserId: null, expiresAt: null },
    ]);
    await expect(centreSeatCounts("centre-1", NOW)).resolves.toEqual({
      total: 3,
      used: 1,
      available: 2,
    });
  });
});

describe("revoke membership", () => {
  it("frees the seat; subscription expiry untouched (no subscription write)", async () => {
    mocks.centreFindFirst.mockResolvedValue({ id: "centre-1" });
    mocks.memberUpdateMany.mockResolvedValue({ count: 1 });
    mocks.seatUpdateMany.mockResolvedValue({ count: 1 });
    const result = await removeMember("owner-1", "centre-1", "student-1", NOW);
    expect(result).toEqual({ ok: true, value: { removed: true } });
    expect(mocks.seatUpdateMany).toHaveBeenCalledWith({
      where: { centreId: "centre-1", assignedUserId: "student-1", expiresAt: { gt: NOW } },
      data: { assignedUserId: null, assignedAt: null, expiresAt: null },
    });
    expect(mocks.subscriptionCreate).not.toHaveBeenCalled();
  });
});

describe("seat claiming lock", () => {
  it("locked centre: joining claims no seat", async () => {
    const { consumeCentreSeat } = await import("./centre");
    mocks.centreFindUnique.mockResolvedValue({ seatsLocked: true });
    await expect(consumeCentreSeat("centre-1", "student-1", NOW)).resolves.toEqual({
      seatGranted: false,
      seatEndsAt: null,
    });
    expect(mocks.seatFindMany).not.toHaveBeenCalled();
  });

  it("owner can lock and unlock; non-owner cannot", async () => {
    const { setSeatsLocked } = await import("./centre");
    mocks.centreUpdateMany.mockResolvedValue({ count: 1 });
    await expect(setSeatsLocked("owner-1", "centre-1", true)).resolves.toEqual({
      ok: true,
      value: { seatsLocked: true },
    });
    expect(mocks.centreUpdateMany).toHaveBeenCalledWith({
      where: { id: "centre-1", ownerId: "owner-1" },
      data: { seatsLocked: true },
    });
    mocks.centreUpdateMany.mockResolvedValue({ count: 0 });
    await expect(setSeatsLocked("intruder", "centre-1", false)).resolves.toEqual({
      ok: false,
      error: "not-owner",
    });
  });
});

describe("rankCohortLeaderboard", () => {
  const member = (name: string, projectedLatest: number | null, sessionsLast7Days = 0, currentStreak = 0) => ({
    studentId: name, name, sessionsLast7Days, sessionsLast28Days: 0,
    lastActiveAt: null, currentStreak, projectedLatest, projectedDelta: null,
    seatEndsAt: null, seatActive: false,
  });
  it("ranks by projected score, unscored below scored, ties share a rank", () => {
    const board = rankCohortLeaderboard([
      member("NoMockActive", null, 9, 5),
      member("Top", 320, 1),
      member("TiedB", 280, 3),
      member("TiedA", 280, 7),
      member("NoMockQuiet", null, 1),
    ]);
    expect(board.map((e) => [e.rank, e.name])).toEqual([
      [1, "Top"], [2, "TiedA"], [2, "TiedB"], [4, "NoMockActive"], [5, "NoMockQuiet"],
    ]);
  });
  it("empty cohort gives an empty leaderboard", () => {
    expect(rankCohortLeaderboard([])).toEqual([]);
  });
});
