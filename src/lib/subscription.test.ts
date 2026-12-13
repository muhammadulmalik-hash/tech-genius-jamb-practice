import { describe, expect, it, vi } from "vitest";
import { claimOfflineMockGroup, grantSubscriptionFromPayment, getCompletedMockCount, getMockGroup, getQuestionBatch, questionBatchFor } from "./subscription";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findFirst: vi.fn(),
  count: vi.fn().mockResolvedValue(0),
  update: vi.fn().mockResolvedValue({}),
  updateMany: vi.fn().mockResolvedValue({ count: 1 }),
  create: vi.fn().mockResolvedValue({}),
  userFindUnique: vi.fn().mockResolvedValue({ offlineMockDownloadCount: 0 }),
  userUpdate: vi.fn(),
  seatCreateMany: vi.fn().mockResolvedValue({ count: 10 }),
  $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
    fn({
      payment: { updateMany: mocks.updateMany },
      subscription: { findFirst: mocks.findFirst, create: mocks.create },
      centreSeat: { createMany: mocks.seatCreateMany },
    }),
  ),
}));

vi.mock("./prisma", () => ({
  prisma: {
    payment: { findUnique: mocks.findUnique, update: mocks.update, updateMany: mocks.updateMany },
    subscription: { findFirst: mocks.findFirst, create: mocks.create },
    attempt: { count: mocks.count },
    user: { findUnique: mocks.userFindUnique, update: mocks.userUpdate, updateMany: vi.fn() },
    centreSeat: { createMany: mocks.seatCreateMany },
    $transaction: mocks.$transaction,
  },
}));

const DAY = 24 * 60 * 60 * 1000;

function verified(paidAt: Date) {
  return {
    ok: true,
    status: "success",
    currency: "NGN",
    amountKobo: 300000,
    paidAt,
    email: "student@example.com",
    reference: "", // empty = not asserted; mismatch test sets it explicitly
  };
}

  it("grants 7 days for a Starter Week payment", async () => {
    const paidAt = new Date("2026-12-13T10:00:00.000Z");
    mocks.findUnique.mockResolvedValue({ userId: "user-1", status: "pending", plan: "week", durationDays: 7 });
    mocks.findFirst.mockResolvedValue(null);
    const result = await grantSubscriptionFromPayment("user-1", "ref-week", {
      ...verified(paidAt),
      amountKobo: 50000,
    });
    expect(result).toMatchObject({ granted: true, durationDays: 7, planLabel: "Starter Week — ₦500 for 7 days" });
    expect(mocks.create).toHaveBeenCalledWith({
      data: { userId: "user-1", startsAt: paidAt, endsAt: new Date(paidAt.getTime() + 7 * DAY) },
    });
  });

  it("grants 90 days for Term and 365 for Admission Year, stacking onto active access", async () => {
    const paidAt = new Date("2026-12-13T10:00:00.000Z");
    const currentEndsAt = new Date("2026-12-20T00:00:00.000Z");
    mocks.findUnique.mockResolvedValue({ userId: "user-1", status: "pending", plan: "term", durationDays: 90 });
    mocks.findFirst.mockResolvedValue({ endsAt: currentEndsAt });
    const term = await grantSubscriptionFromPayment("user-1", "ref-term", {
      ...verified(paidAt),
      amountKobo: 300000,
    });
    expect(term).toMatchObject({ granted: true, durationDays: 90, endsAt: new Date(currentEndsAt.getTime() + 90 * DAY) });
    mocks.findUnique.mockResolvedValue({ userId: "user-1", status: "pending", plan: "year", durationDays: 365 });
    mocks.findFirst.mockResolvedValue(null);
    const year = await grantSubscriptionFromPayment("user-1", "ref-year", {
      ...verified(paidAt),
      amountKobo: 1000000,
    });
    expect(year).toMatchObject({ granted: true, durationDays: 365, endsAt: new Date(paidAt.getTime() + 365 * DAY) });
  });

  it("refuses underpaying the chosen plan even if it covers a cheaper plan", async () => {
    const paidAt = new Date("2026-12-13T10:00:00.000Z");
    mocks.findUnique.mockResolvedValue({ userId: "user-1", status: "pending", plan: "year", durationDays: 365 });
    const result = await grantSubscriptionFromPayment("user-1", "ref-under", {
      ...verified(paidAt),
      amountKobo: 150000,
    });
    expect(result.granted).toBe(false);
  });

  it("centre-seat payment creates quantity seats, no personal subscription", async () => {
    const paidAt = new Date("2026-12-13T10:00:00.000Z");
    mocks.findUnique.mockResolvedValue({
      userId: "owner-1", status: "pending", plan: "centre-seat",
      durationDays: 90, quantity: 10, centreId: "centre-1",
    });
    const result = await grantSubscriptionFromPayment("owner-1", "ref-seats", {
      ...verified(paidAt),
      amountKobo: 2000000,
    });
    expect(result).toMatchObject({ granted: true, durationDays: 90 });
    expect(mocks.seatCreateMany).toHaveBeenCalledWith({
      data: Array.from({ length: 10 }, () => ({ centreId: "centre-1" })),
    });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("refuses underpaying centre seats", async () => {
    const paidAt = new Date("2026-12-13T10:00:00.000Z");
    mocks.findUnique.mockResolvedValue({
      userId: "owner-1", status: "pending", plan: "centre-seat",
      durationDays: 90, quantity: 10, centreId: "centre-1",
    });
    const result = await grantSubscriptionFromPayment("owner-1", "ref-seats-under", {
      ...verified(paidAt),
      amountKobo: 200000,
    });
    expect(result.granted).toBe(false);
    expect(mocks.seatCreateMany).not.toHaveBeenCalled();
  });

describe("grantSubscriptionFromPayment", () => {
  it("extends onto the end of a still-active subscription", async () => {
    const paidAt = new Date("2026-12-03T10:00:00.000Z");
    const currentEndsAt = new Date("2026-12-20T00:00:00.000Z");
    mocks.findUnique.mockResolvedValue({ userId: "user-1", status: "pending" });
    mocks.findFirst.mockResolvedValue({ endsAt: currentEndsAt });
    const result = await grantSubscriptionFromPayment("user-1", "ref-1", verified(paidAt));
    // The extra month starts when the current one ends — no days lost.
    expect(mocks.create).toHaveBeenCalledWith({
      data: {
        userId: "user-1",
        startsAt: currentEndsAt,
        endsAt: new Date(currentEndsAt.getTime() + 30 * DAY),
      },
    });
    expect(result).toEqual({
      granted: true,
      startsAt: currentEndsAt,
      endsAt: new Date(currentEndsAt.getTime() + 30 * DAY),
      alreadyGranted: false,
      planLabel: "₦3,000/month",
      durationDays: 30,
    });
  });

  it("starts a fresh month from the payment date when the old one expired", async () => {
    const paidAt = new Date("2026-12-03T10:00:00.000Z");
    mocks.findUnique.mockResolvedValue({ userId: "user-1", status: "pending" });
    mocks.findFirst.mockResolvedValue({ endsAt: new Date("2026-11-20T00:00:00.000Z") });
    const result = await grantSubscriptionFromPayment("user-1", "ref-2", verified(paidAt));
    expect(mocks.create).toHaveBeenCalledWith({
      data: {
        userId: "user-1",
        startsAt: paidAt,
        endsAt: new Date(paidAt.getTime() + 30 * DAY),
      },
    });
    expect(result).toEqual({
      granted: true,
      startsAt: paidAt,
      endsAt: new Date(paidAt.getTime() + 30 * DAY),
      alreadyGranted: false,
      planLabel: "₦3,000/month",
      durationDays: 30,
    });
  });

  it("starts a fresh month from the payment date for a first subscription", async () => {
    const paidAt = new Date("2026-12-03T10:00:00.000Z");
    mocks.findUnique.mockResolvedValue({ userId: "user-1", status: "pending" });
    mocks.findFirst.mockResolvedValue(null);
    const result = await grantSubscriptionFromPayment("user-1", "ref-3", verified(paidAt));
    expect(mocks.create).toHaveBeenCalledWith({
      data: {
        userId: "user-1",
        startsAt: paidAt,
        endsAt: new Date(paidAt.getTime() + 30 * DAY),
      },
    });
    expect(result.granted).toBe(true);
  });

  it("does not create a second subscription for an already-granted payment", async () => {
    const paidAt = new Date("2026-12-03T10:00:00.000Z");
    const existingEndsAt = new Date("2027-01-19T00:00:00.000Z");
    mocks.create.mockClear();
    mocks.findUnique.mockResolvedValue({ userId: "user-1", status: "success" });
    // Already success in the DB: the atomic claim matches no row.
    mocks.updateMany.mockResolvedValueOnce({ count: 0 });
    mocks.findFirst.mockResolvedValue({ endsAt: existingEndsAt });
    const result = await grantSubscriptionFromPayment("user-1", "ref-4", verified(paidAt));
    expect(mocks.create).not.toHaveBeenCalled();
    expect(result).toEqual({
      granted: true,
      startsAt: new Date(existingEndsAt.getTime() - 30 * DAY),
      endsAt: existingEndsAt,
      alreadyGranted: true,
      planLabel: "₦3,000/month",
      durationDays: 30,
    });
  });

  it("refuses a payment for less than the monthly price", async () => {
    const paidAt = new Date("2026-12-03T10:00:00.000Z");
    mocks.findUnique.mockResolvedValue({ userId: "user-1", status: "pending" });
    const result = await grantSubscriptionFromPayment("user-1", "ref-5", {
      ...verified(paidAt),
      amountKobo: 100000,
    });
    expect(result.granted).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("grants a payment that covers the price plus the Paystack fee", async () => {
    // Paystack charges ₦3,147.21 when the 1.5% + ₦100 fee is passed
    // on to the payer — that still buys the same one-month subscription.
    const paidAt = new Date("2026-12-03T10:00:00.000Z");
    mocks.findUnique.mockResolvedValue({ userId: "user-1", status: "pending" });
    mocks.findFirst.mockResolvedValue(null);
    const result = await grantSubscriptionFromPayment("user-1", "ref-6", {
      ...verified(paidAt),
      amountKobo: 314721,
    });
    expect(result.granted).toBe(true);
    expect(mocks.create).toHaveBeenCalledWith({
      data: {
        userId: "user-1",
        startsAt: paidAt,
        endsAt: new Date(paidAt.getTime() + 30 * DAY),
      },
    });
  });
});


describe("grantSubscriptionFromPayment — simultaneous verification race", () => {
  it("grants exactly once when webhook and callback verify at the same instant", async () => {
    const paidAt = new Date("2026-12-13T10:00:00.000Z");
    mocks.create.mockClear(); mocks.updateMany.mockClear();
    // Both verifications read the payment before either grants.
    mocks.findUnique.mockResolvedValue({ userId: "user-1", status: "initialized", plan: "week", durationDays: 7 });
    mocks.findFirst.mockResolvedValue(null);
    // The atomic claim: first updateMany wins (count 1), second loses (count 0).
    mocks.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    const [a, b] = await Promise.all([
      grantSubscriptionFromPayment("user-1", "ref-race", { ...verified(paidAt), amountKobo: 50000 }),
      grantSubscriptionFromPayment("user-1", "ref-race", { ...verified(paidAt), amountKobo: 50000 }),
    ]);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect([a, b].filter((r) => r.granted && !r.alreadyGranted)).toHaveLength(1);
    expect([a, b].filter((r) => r.granted && r.alreadyGranted)).toHaveLength(1);
    // The claim itself is the guard: only a not-yet-success row matches.
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { reference: "ref-race", status: { not: "success" } },
      data: { status: "success", paidAt },
    });
  });

  it("creates centre seats exactly once under the same race", async () => {
    const paidAt = new Date("2026-12-13T10:00:00.000Z");
    mocks.create.mockClear(); mocks.seatCreateMany.mockClear(); mocks.updateMany.mockClear();
    mocks.findUnique.mockResolvedValue({
      userId: "owner-1", status: "initialized", plan: "centre-seat",
      durationDays: 90, quantity: 10, centreId: "centre-1",
    });
    mocks.findFirst.mockResolvedValue(null);
    mocks.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    await Promise.all([
      grantSubscriptionFromPayment("owner-1", "ref-seats-race", { ...verified(paidAt), amountKobo: 2000000 }),
      grantSubscriptionFromPayment("owner-1", "ref-seats-race", { ...verified(paidAt), amountKobo: 2000000 }),
    ]);
    expect(mocks.seatCreateMany).toHaveBeenCalledTimes(1);
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

describe("grantSubscriptionFromPayment — audit guards", () => {
  it("refuses when Paystack verified a different reference", async () => {
    const paidAt = new Date("2026-12-13T10:00:00.000Z");
    mocks.create.mockClear();
    mocks.findUnique.mockResolvedValue({ userId: "user-1", status: "initialized", plan: "week", durationDays: 7, amountKobo: 50000 });
    const result = await grantSubscriptionFromPayment("user-1", "ref-a", {
      ...verified(paidAt), amountKobo: 50000, reference: "ref-b",
    });
    expect(result.granted).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("refuses below the amount snapshotted at checkout even if plan price dropped", async () => {
    const paidAt = new Date("2026-12-13T10:00:00.000Z");
    mocks.create.mockClear();
    // Checkout quoted ₦3,000 (legacy snapshot); paying ₦1,500 must not grant.
    mocks.findUnique.mockResolvedValue({ userId: "user-1", status: "initialized", plan: "month", durationDays: 30, amountKobo: 300000 });
    const result = await grantSubscriptionFromPayment("user-1", "ref-snap", {
      ...verified(paidAt), amountKobo: 150000, reference: "ref-snap",
    });
    expect(result.granted).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

describe("questionBatchFor — the automatic question set", () => {
  const now = new Date("2026-12-03T12:00:00.000Z");
  const daysAgo = (n: number) => new Date(now.getTime() - n * DAY);

  it("never subscribed → Set 1", () => {
    expect(questionBatchFor(null, now)).toBe(1);
  });

  it("day 10 of the first subscription → Set 1", () => {
    expect(questionBatchFor(daysAgo(10), now)).toBe(1);
  });

  it("day 30 of the first subscription → still Set 1", () => {
    expect(questionBatchFor(daysAgo(29), now)).toBe(1);
  });

  it("day 31 of the first subscription → Set 2", () => {
    expect(questionBatchFor(daysAgo(30), now)).toBe(2);
  });

  it("day 61 → Set 1 again (the rotation cycles back)", () => {
    expect(questionBatchFor(daysAgo(60), now)).toBe(1);
  });

  it("day 90 → Set 2 (month 4 of the rotation)", () => {
    expect(questionBatchFor(daysAgo(90), now)).toBe(2);
  });

  it("day 121 → Set 1 (month 5 of the rotation)", () => {
    expect(questionBatchFor(daysAgo(120), now)).toBe(1);
  });

  it("a third set joins the rotation: day 61 → Set 3", () => {
    expect(questionBatchFor(daysAgo(60), now, 3)).toBe(3);
  });

  it("with 3 sets, day 91 → Set 1 and day 121 → Set 2", () => {
    expect(questionBatchFor(daysAgo(90), now, 3)).toBe(1);
    expect(questionBatchFor(daysAgo(120), now, 3)).toBe(2);
  });
});

describe("getQuestionBatch", () => {
  it("never subscribed → Set 1", async () => {
    mocks.findFirst.mockClear();
    mocks.findFirst.mockResolvedValue(null);
    expect(await getQuestionBatch("user-1")).toBe(1);
    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { userId: "user-1" },
      orderBy: { startsAt: "asc" },
      select: { startsAt: true },
    });
  });

  it("first subscription 10 days ago → Set 1", async () => {
    mocks.findFirst.mockResolvedValue({ startsAt: new Date(Date.now() - 10 * DAY) });
    expect(await getQuestionBatch("user-1")).toBe(1);
  });

  it("first subscription 40 days ago → Set 2", async () => {
    mocks.findFirst.mockResolvedValue({ startsAt: new Date(Date.now() - 40 * DAY) });
    expect(await getQuestionBatch("user-1")).toBe(2);
  });

  it("lapsed then resubscribed → the FIRST subscription still decides the rotation (60 days → Set 1)", async () => {
    // The query takes the earliest startsAt, so a fresh second
    // subscription does not put the student back to the start —
    // the rotation keeps counting from their first subscription.
    mocks.findFirst.mockResolvedValue({ startsAt: new Date(Date.now() - 60 * DAY) });
    expect(await getQuestionBatch("user-1")).toBe(1);
  });

  it("first subscription 100 days ago → Set 2 (month 4 of the rotation)", async () => {
    mocks.findFirst.mockResolvedValue({ startsAt: new Date(Date.now() - 100 * DAY) });
    expect(await getQuestionBatch("user-1")).toBe(2);
  });
});

describe("getMockGroup", () => {
  it("counts finished mocks from the Attempt rows and cycles 1..7", async () => {
    // The count is the finished mocks: 0 → group 1, 1 → group 2,
    // 6 → group 7, 7 → group 1 again, 13 → group 7, 14 → group 1.
    const cases: [number, number][] = [
      [0, 1],
      [1, 2],
      [6, 7],
      [7, 1],
      [13, 7],
      [14, 1],
    ];
    for (const [count, group] of cases) {
      mocks.count.mockResolvedValue(count);
      expect(await getMockGroup("user-1")).toBe(group);
      expect(await getCompletedMockCount("user-1")).toBe(count);
    }
    // Only finished mocks count: the query is scoped to mode "mock",
    // so finished practice sessions never move the group on.
    expect(mocks.count).toHaveBeenCalledWith({ where: { userId: "user-1", mode: "mock" } });
  });

  it("offline full-mock downloads advance the same rotation", async () => {
    // 1 finished online mock + 2 offline downloads → next is group 4.
    mocks.count.mockResolvedValue(1);
    mocks.userFindUnique.mockResolvedValue({ offlineMockDownloadCount: 2 });
    expect(await getMockGroup("user-1")).toBe(4);

    // Claiming a download returns this download's group and moves
    // the counter on, so the next download is the next group.
    let downloads = 2;
    mocks.userUpdate.mockImplementation(async () => ({ offlineMockDownloadCount: ++downloads }));
    expect(await claimOfflineMockGroup("user-1")).toBe(4);
    expect(await claimOfflineMockGroup("user-1")).toBe(5);
    expect(mocks.userUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: { offlineMockDownloadCount: { increment: 1 } },
    }));
  });
});
