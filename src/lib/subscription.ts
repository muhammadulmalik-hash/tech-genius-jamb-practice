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
 *   idempotent on the Paystack reference: the Payment row is
 *   unique on reference, so a second verification of the same
 *   payment finds the row already marked success and does nothing.
 * - A month is 30 days. Renewal extends from the payment date:
 *   endsAt is paidAt + 30 days.
 * - The amount is checked against the decided monthly price
 *   (₦3,000, see ./pricing): a payment for less never grants.
 */

import { prisma } from "./prisma";
import { getMonthlyPriceKobo, SUBSCRIPTION_DAYS } from "./pricing";
import type { PaystackVerifyResult } from "./paystack";

export type ActiveSubscription = {
  id: string;
  startsAt: Date;
  endsAt: Date;
};

/** The student's current subscription, or null when none is active. */
export async function getActiveSubscription(userId: string): Promise<ActiveSubscription | null> {
  if (!prisma) return null;
  const now = new Date();
  const sub = await prisma.subscription.findFirst({
    where: { userId, endsAt: { gt: now } },
    orderBy: { endsAt: "desc" },
  });
  if (!sub) return null;
  return { id: sub.id, startsAt: sub.startsAt, endsAt: sub.endsAt };
}

/** True only when the student has an active subscription right now. */
export async function hasActiveSubscription(userId: string): Promise<boolean> {
  return (await getActiveSubscription(userId)) !== null;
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
  | { granted: true; endsAt: Date; alreadyGranted: boolean }
  | { granted: false; reason: string };

/**
 * Grant (or confirm) one month of access from a verified Paystack
 * payment. Checks, in order: the payment succeeded, it was charged
 * in Naira, the amount is exactly the monthly price, and the
 * payment belongs to this student. Then marks the Payment row
 * success and creates the Subscription — or, when the reference was
 * already granted, reports alreadyGranted without creating a second
 * subscription.
 */
export async function grantSubscriptionFromPayment(
  userId: string,
  reference: string,
  verified: PaystackVerifyResult,
): Promise<GrantResult> {
  if (!prisma) return { granted: false, reason: "Account storage is not set up yet." };
  if (!verified.ok) return { granted: false, reason: `Payment ${verified.status || "not successful"}.` };
  if (verified.currency !== "NGN") {
    return { granted: false, reason: `Payment was charged in ${verified.currency || "an unknown currency"}, not Naira.` };
  }
  if (verified.amountKobo !== getMonthlyPriceKobo()) {
    return { granted: false, reason: "Payment amount does not match the ₦3,000 monthly price." };
  }
  const payment = await prisma.payment.findUnique({ where: { reference } });
  if (!payment) return { granted: false, reason: "No payment with that reference." };
  if (payment.userId !== userId) {
    return { granted: false, reason: "That payment belongs to a different account." };
  }
  if (payment.status === "success") {
    const existing = await prisma.subscription.findFirst({
      where: { userId },
      orderBy: { endsAt: "desc" },
    });
    return {
      granted: true,
      endsAt: existing?.endsAt ?? new Date(),
      alreadyGranted: true,
    };
  }
  const paidAt = verified.paidAt ?? new Date();
  const endsAt = new Date(paidAt.getTime() + SUBSCRIPTION_DAYS * 24 * 60 * 60 * 1000);
  await prisma.$transaction([
    prisma.payment.update({
      where: { reference },
      data: { status: "success", paidAt },
    }),
    prisma.subscription.create({
      data: { userId, startsAt: paidAt, endsAt },
    }),
  ]);
  return { granted: true, endsAt, alreadyGranted: false };
}
