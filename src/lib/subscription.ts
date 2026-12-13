/**
 * Subscriptions — who may practise, and how access is granted.
 *
 * The rule is simple and strict: practice is locked without an
 * active subscription, and a subscription exists ONLY after the
 * server verifies a Paystack payment (see ./paystack.ts). Nothing
 * the browser sends can grant or extend access.
 *
 * - `grantSubscriptionFromPayment` is the single grant path, used
 *   by both the checkout callback and the Paystack webhook. It is
 *   idempotent on the Paystack reference: inside one transaction
 *   it atomically claims the Payment row (status not-success ->
 *   success via updateMany) and only the claim winner creates the
 *   subscription/seats, so simultaneous webhook + callback
 *   verifications cannot grant twice.
 * - Extending adds the plan's days onto the end of a still-active
 *   subscription, so renewing early never wastes days; when
 *   nothing is active, a payment starts fresh from payment date.
 * - The amount is checked against the plan snapshot stored on
 *   the Payment row (see ./pricing): a payment for less never
 *   grants. Pre-ladder payments (no plan) grant the old 30 days.
 */

import { prisma } from "./prisma";
import { withDbRetry } from "./dbRetry";
import { CENTRE_SEAT_DAYS, CENTRE_SEAT_PRICE_NGN, formatNaira, LEGACY_MONTHLY_PRICE_NGN, planById, planLabel, SUBSCRIPTION_DAYS } from "./pricing";
import { QUESTION_BATCH_COUNT } from "./questions";
import { groupForMockIndex } from "./jamb";
import type { PaystackVerifyResult } from "./paystack";

export type ActiveSubscription = {
  id: string;
  startsAt: Date;
  endsAt: Date;
};

/** The student's current subscription, or null when none is active. */
export async function getActiveSubscription(userId: string): Promise<ActiveSubscription | null> {
  if (!prisma) return null;
  const db = prisma;
  const now = new Date();
  // One retry when the connection died (see ./dbRetry): this read
  // runs on every question fetch, through hasActiveSubscription.
  const sub = await withDbRetry(() =>
    db.subscription.findFirst({
      where: { userId, endsAt: { gt: now } },
      orderBy: { endsAt: "desc" },
    }),
  );
  if (!sub) return null;
  return { id: sub.id, startsAt: sub.startsAt, endsAt: sub.endsAt };
}

/** True only when the student has an active subscription right now. */
export async function hasActiveSubscription(userId: string): Promise<boolean> {
  return (await getActiveSubscription(userId)) !== null;
}

/**
 * Which question set a student practises from, from the start of
 * their FIRST-EVER subscription — or 1 when they never subscribed.
 * Pure, so the rule is testable without a database: `now` is
 * injectable, defaulting to right now.
 *
 * The sets rotate continuously, one per subscription month (a
 * month is 30 days), cycling through every set that exists:
 *
 * - Never subscribed → Set 1.
 * - Month 1 (days 0–29) → Set 1; month 2 (days 30–59) → Set 2;
 *   month 3 (days 60–89) → Set 1 again, month 4 → Set 2, and so
 *   on — the rotation never stops while the subscription months
 *   keep counting.
 * - When a new set is added (its files land and
 *   QUESTION_BATCH_COUNT grows), it joins the rotation on its
 *   own: with 3 sets, month 3 → Set 3, month 4 → Set 1, month 5
 *   → Set 2, month 6 → Set 3. Nothing else has to change.
 * - A student who lapses and resubscribes later keeps rotating
 *   from their FIRST subscription — the months keep counting from
 *   there, they are never put back to the start.
 */
export function questionBatchFor(
  firstStartsAt: Date | null,
  now = new Date(),
  batchCount = QUESTION_BATCH_COUNT,
): number {
  if (!firstStartsAt) return 1;
  const elapsedDays = (now.getTime() - firstStartsAt.getTime()) / (24 * 60 * 60 * 1000);
  const monthsElapsed = Math.floor(elapsedDays / SUBSCRIPTION_DAYS);
  return (monthsElapsed % batchCount) + 1;
}

/**
 * The student's question set, computed from their subscription
 * history — never stored, no button, no cron. The mock and
 * practice pages call this on every load, so the student faces
 * the next set automatically as each new subscription month
 * begins. Without a database (or with no subscription rows at
 * all) the answer is Set 1.
 */
export async function getQuestionBatch(userId: string): Promise<number> {
  if (!prisma) return 1;
  const first = await prisma.subscription.findFirst({
    where: { userId },
    orderBy: { startsAt: "asc" },
    select: { startsAt: true },
  });
  return questionBatchFor(first?.startsAt ?? null);
}

/**
 * How many mocks a student has finished: one Attempt row with
 * mode "mock" per finished mock (see POST /api/attempts — a mock
 * that is started but never submitted creates no row, so the
 * student retries the same group when they come back). Without a
 * database the count is 0, so the first group.
 */
export async function getCompletedMockCount(userId: string): Promise<number> {
  if (!prisma) return 0;
  return prisma.attempt.count({ where: { userId, mode: "mock" } });
}

/**
 * Which group of the current set the student's next mock draws
 * from — 1st mock group 1, 2nd group 2, … 7th group 7, 8th group
 * 1 again (see groupForMockIndex in ./jamb). Online and offline
 * share one rotation: finishing an online mock AND downloading
 * an offline full mock each advance it by one group. The set rotation by
 * subscription month (getQuestionBatch) is untouched: groups apply
 * WITHIN the current set, so a student in Set 2 cycles through
 * Set 2's groups.
 */
export async function getMockGroup(userId: string): Promise<number> {
  const [completed, downloads] = await Promise.all([
    getCompletedMockCount(userId),
    getOfflineMockDownloadCount(userId),
  ]);
  return groupForMockIndex(completed + downloads);
}

/** Full-mock offline packs this student has ever downloaded. */
export async function getOfflineMockDownloadCount(userId: string): Promise<number> {
  if (!prisma) return 0;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { offlineMockDownloadCount: true },
  });
  return user?.offlineMockDownloadCount ?? 0;
}

/**
 * Claim the next offline full-mock group: atomically counts this
 * download, so the NEXT download (or online mock) moves to the
 * next group — exactly as finishing an online mock advances it.
 * Returns the group for THIS download. If issuing the pack then
 * fails, call releaseOfflineMockDownload to hand the group back.
 */
export async function claimOfflineMockGroup(userId: string): Promise<number> {
  if (!prisma) return groupForMockIndex(0);
  const [completed, user] = await Promise.all([
    getCompletedMockCount(userId),
    prisma.user.update({
      where: { id: userId },
      data: { offlineMockDownloadCount: { increment: 1 } },
      select: { offlineMockDownloadCount: true },
    }),
  ]);
  // The increment already counted this download; its group is
  // the one before the counter moved on.
  return groupForMockIndex(completed + user.offlineMockDownloadCount - 1);
}

/** Undo a claim when the pack could not be issued after all. */
export async function releaseOfflineMockDownload(userId: string): Promise<void> {
  if (!prisma) return;
  await prisma.user.updateMany({
    where: { id: userId, offlineMockDownloadCount: { gt: 0 } },
    data: { offlineMockDownloadCount: { decrement: 1 } },
  }).catch(() => {});
}

/** The student's most recent subscription, active or expired, for display. */
export async function getLatestSubscription(userId: string): Promise<ActiveSubscription | null> {
  if (!prisma) return null;
  const sub = await prisma.subscription.findFirst({
    where: { userId },
    orderBy: { endsAt: "desc" },
  });
  if (!sub) return null;
  return { id: sub.id, startsAt: sub.startsAt, endsAt: sub.endsAt };
}

export type GrantResult =
  | {
      granted: true;
      startsAt: Date;
      endsAt: Date;
      alreadyGranted: boolean;
      planLabel: string;
      durationDays: number;
    }
  | { granted: false; reason: string };

/**
 * Grant (or confirm) the paid plan's access from a verified Paystack
 * payment. Checks, in order: the payment succeeded, it was charged
 * in Naira, the amount covers the plan price, and the
 * payment belongs to this student. Then marks the Payment row
 * success and creates the Subscription — or, when the reference was
 * already granted, reports alreadyGranted without creating a second
 * subscription.
 *
 * Extending vs renewing: when the student still has an active
 * subscription, the plan's days are added onto the end of it
 * (startsAt is the current endsAt), so days are never lost by
 * paying early. When nothing is active — expired or never had
 * one — access starts fresh from the payment date.
 */
export async function grantSubscriptionFromPayment(
  userId: string,
  reference: string,
  verified: PaystackVerifyResult,
): Promise<GrantResult> {
  if (!prisma) return { granted: false, reason: "Account storage is not set up yet." };
  if (!verified.ok) return { granted: false, reason: `Payment ${verified.status || "not successful"}.` };
  if (verified.reference && verified.reference !== reference) {
    return { granted: false, reason: "That payment reference does not match." };
  }
  if (verified.currency !== "NGN") {
    return { granted: false, reason: `Payment was charged in ${verified.currency || "an unknown currency"}, not Naira.` };
  }
  const payment = await prisma.payment.findUnique({ where: { reference } });
  if (!payment) return { granted: false, reason: "No payment with that reference." };
  if (payment.userId !== userId) {
    return { granted: false, reason: "That payment belongs to a different account." };
  }
  // The plan snapshot stored when checkout started decides price
  // and duration. Payments started before the pricing ladder have
  // no plan: they are the old ₦3,000 month and grant 30 days.
  const isCentreSeats = payment.plan === "centre-seat";
  const quantity = payment.quantity && payment.quantity > 0 ? payment.quantity : 0;
  const plan = planById(payment.plan);
  const priceNgn = isCentreSeats
    ? CENTRE_SEAT_PRICE_NGN * quantity
    : plan
      ? plan.priceNgn
      : LEGACY_MONTHLY_PRICE_NGN;
  const durationDays = isCentreSeats
    ? CENTRE_SEAT_DAYS
    : payment.durationDays && payment.durationDays > 0
      ? payment.durationDays
      : plan
        ? plan.days
        : SUBSCRIPTION_DAYS;
  const label = isCentreSeats
    ? `Centre seats — ${quantity} × ${formatNaira(CENTRE_SEAT_PRICE_NGN)} for 3 months`
    : plan
      ? planLabel(plan)
      : `${formatNaira(LEGACY_MONTHLY_PRICE_NGN)}/month`;
  if (isCentreSeats && (!quantity || !payment.centreId)) {
    return { granted: false, reason: "That seat payment is missing its centre or quantity." };
  }
  // Paystack can charge more than the price when the checkout
  // passes the transaction fee on to the payer, so a payment that
  // covers the plan price grants access. Paying less never does,
  // and overpaying buys no extra days.
  // Floor is the higher of today's plan price and the amount
  // snapshotted when checkout started, so a later price change
  // can never make an old checkout grant for less than it quoted.
  const floorKobo = Math.max(priceNgn * 100, payment.amountKobo ?? 0);
  if (verified.amountKobo < floorKobo) {
    return { granted: false, reason: `Payment is less than the ${label} price.` };
  }
  const paidAt = verified.paidAt ?? new Date();
  // Atomic claim + grant in ONE transaction: updateMany only
  // matches while the row is not yet success, so when the webhook
  // and the success page verify at the same instant exactly one
  // of them claims the payment and grants; the other sees count 0
  // and reports alreadyGranted. If creating the subscription or
  // seats fails, the claim rolls back with it, so a later retry
  // can still grant.
  const outcome = await prisma.$transaction(async (tx) => {
    const claim = await tx.payment.updateMany({
      where: { reference, status: { not: "success" } },
      data: { status: "success", paidAt },
    });
    if (claim.count === 0) return { alreadyGranted: true as const };
    if (isCentreSeats) {
      // Seat purchase: create the seat pool rows for the centre;
      // the owner gains no personal subscription from it. Students
      // consume seats on joining (see ./centre consumeCentreSeat).
      await tx.centreSeat.createMany({
        data: Array.from({ length: quantity }, () => ({ centreId: payment.centreId! })),
      });
      return {
        alreadyGranted: false as const,
        startsAt: paidAt,
        endsAt: new Date(paidAt.getTime() + durationDays * 24 * 60 * 60 * 1000),
      };
    }
    const latest = await tx.subscription.findFirst({
      where: { userId },
      orderBy: { endsAt: "desc" },
    });
    // Still subscribed? The plan starts when the current access
    // ends, so paying early loses no days. Otherwise it starts
    // fresh from the payment date.
    const startsAt = latest && latest.endsAt > paidAt ? latest.endsAt : paidAt;
    const endsAt = new Date(startsAt.getTime() + durationDays * 24 * 60 * 60 * 1000);
    await tx.subscription.create({ data: { userId, startsAt, endsAt } });
    return { alreadyGranted: false as const, startsAt, endsAt };
  });
  if (outcome.alreadyGranted) {
    if (isCentreSeats) {
      const startsAt = payment.paidAt ?? paidAt;
      return {
        granted: true,
        startsAt,
        endsAt: new Date(startsAt.getTime() + durationDays * 24 * 60 * 60 * 1000),
        alreadyGranted: true,
        planLabel: label,
        durationDays,
      };
    }
    const existing = await prisma.subscription.findFirst({
      where: { userId },
      orderBy: { endsAt: "desc" },
    });
    const endsAt = existing?.endsAt ?? new Date();
    return {
      granted: true,
      startsAt: new Date(endsAt.getTime() - durationDays * 24 * 60 * 60 * 1000),
      endsAt,
      alreadyGranted: true,
      planLabel: label,
      durationDays,
    };
  }
  return {
    granted: true,
    startsAt: outcome.startsAt,
    endsAt: outcome.endsAt,
    alreadyGranted: false,
    planLabel: label,
    durationDays,
  };
}
