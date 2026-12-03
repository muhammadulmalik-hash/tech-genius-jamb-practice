import { describe, expect, it, vi } from "vitest";
import { grantSubscriptionFromPayment } from "./subscription";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findFirst: vi.fn(),
  update: vi.fn().mockResolvedValue({}),
  create: vi.fn().mockResolvedValue({}),
  $transaction: vi.fn(async (ops: unknown[]) => {
    // Run the queued operations in order, as a transaction would.
    for (const op of ops) await op;
    return [];
  }),
}));

vi.mock("./prisma", () => ({
  prisma: {
    payment: { findUnique: mocks.findUnique, update: mocks.update },
    subscription: { findFirst: mocks.findFirst, create: mocks.create },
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
    reference: "ref",
  };
}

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
      endsAt: new Date(currentEndsAt.getTime() + 30 * DAY),
      alreadyGranted: false,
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
      endsAt: new Date(paidAt.getTime() + 30 * DAY),
      alreadyGranted: false,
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
    mocks.findUnique.mockResolvedValue({ userId: "user-1", status: "success" });
    mocks.findFirst.mockResolvedValue({ endsAt: existingEndsAt });
    const result = await grantSubscriptionFromPayment("user-1", "ref-4", verified(paidAt));
    expect(mocks.create).not.toHaveBeenCalled();
    expect(result).toEqual({
      granted: true,
      endsAt: existingEndsAt,
      alreadyGranted: true,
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
});
