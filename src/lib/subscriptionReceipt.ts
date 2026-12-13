/**
 * Subscription receipt emails — SERVER ONLY.
 *
 * When a student pays for a JAMB Practice plan, they
 * get a receipt by email with the subscription details: the plan,
 * the subscription period, the amount paid, the Paystack
 * reference, the payment date, and how to use it. Access is
 * account-based, so there is NO code in the receipt — the student
 * signs in and practises.
 *
 * One rule governs everything here, the same as for granting
 * access: a receipt is sent exactly once per payment. The Payment
 * row carries `receiptSentAt` (null until the receipt is sent).
 * sendSubscriptionReceiptOnce claims the receipt with a single
 * atomic updateMany — only while receiptSentAt is still null — so
 * two callers racing (the verify route and the webhook, or a
 * repeat webhook) cannot both send.
 *
 * A failed receipt never fails the payment: the subscription is
 * already granted, so sendSubscriptionReceiptOnce catches
 * everything, releases the claim (so a later attempt retries),
 * logs without the reference, and returns a result instead of
 * throwing.
 *
 * The email comes from no-reply@techgeniusjambpractice.com
 * over Resend when RESEND_API_KEY is set, and from
 * techgenius872@gmail.com over Gmail SMTP otherwise (see
 * ./mailTransport). The credentials live in RESEND_API_KEY or
 * in GMAIL_USER and GMAIL_APP_PASSWORD (an app password, not
 * the account password) — until either is set, sending is
 * skipped and the receipt is not claimed, so nothing is lost:
 * it will be sent on the next attempt once they are set.
 */

import { type Transporter } from "nodemailer";
import { createMailTransport } from "./mailTransport";
import { formatNaira, SUBSCRIPTION_DAYS } from "./pricing";
import { renderBrandedEmail } from "./emailTemplate";

/** The sender the student sees on the Gmail fallback. */
export const SUBSCRIPTION_RECEIPT_FROM =
  "Tech Genius JAMB Practice <techgenius872@gmail.com>";

/** Where the student signs in to practise. */
export const SITE_URL = "https://techgeniusjambpractice.com";

/** What a receipt carries. `amountKobo` is in kobo (₦1 = 100). */
export type SubscriptionReceiptInput = {
  studentName: string;
  studentEmail: string;
  /** Amount actually paid, in kobo. */
  amountKobo: number;
  /** The Paystack reference for this payment. */
  reference: string;
  /** Plan label, e.g. "Term — ₦3,000 for 3 months". */
  planLabel?: string;
  /** The period this payment bought: startsAt → endsAt. */
  startsAt: Date;
  endsAt: Date;
  /** When the payment arrived. */
  date: Date;
};

/** The smallest database surface sending a receipt needs. */
export interface SubscriptionReceiptStore {
  payment: {
    updateMany(args: {
      where: {
        reference?: string;
        /** Null claims only unclaimed rows; omitted when releasing a claim. */
        receiptSentAt?: null;
      };
      data: { receiptSentAt: Date | null };
    }): Promise<{ count: number }>;
  };
}

export type SendReceiptResult =
  | { sent: true }
  | { sent: false; reason: string };

/** "3 December 2026" — the date format used in receipts. */
function formatReceiptDate(date: Date): string {
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * The start of the month a payment bought, from its end: every
 * subscription is exactly SUBSCRIPTION_DAYS (30) days, and for an
 * extend the new month starts at the old endsAt — so endsAt minus
 * 30 days is always the new month's start.
 */
export function subscriptionStartsAt(endsAt: Date, durationDays = SUBSCRIPTION_DAYS): Date {
  return new Date(endsAt.getTime() - durationDays * 24 * 60 * 60 * 1000);
}

/**
 * Builds the receipt email — subject, plain text and HTML — from
 * the student and the payment. The subscription period is the
 * most prominent thing after the greeting: it is what the student
 * paid for. Everything else is the payment record: the plan,
 * amount paid, Paystack reference, payment date, and how to use
 * it (sign in and practise — no code, access is account-based).
 */
export function buildSubscriptionReceipt(input: SubscriptionReceiptInput): {
  subject: string;
  text: string;
  html: string;
} {
  const subject = "Your Tech Genius JAMB Practice receipt — subscription confirmed";
  const plan = input.planLabel ?? "Subscription";
  const amount = formatNaira(input.amountKobo / 100);
  const period = `${formatReceiptDate(input.startsAt)} – ${formatReceiptDate(input.endsAt)}`;
  const date = formatReceiptDate(input.date);
  const name = input.studentName.trim();
  const greeting = name ? `Hello ${name},` : "Hello,";

  const text = `${greeting}

Thank you for your payment. Your Tech Genius JAMB Practice subscription is confirmed.

Plan: ${plan}
Subscription period: ${period}
Amount paid: ${amount}
Payment reference: ${input.reference}
Date: ${date}

How to use it:
1. Go to ${SITE_URL}
2. Sign in to your account and practise.

Your subscription runs until ${formatReceiptDate(input.endsAt)}. You can extend it from your account page before it runs out.

— Tech Genius JAMB Practice
techgenius872@gmail.com`;

  const html = renderBrandedEmail({
    preheader: `Subscription confirmed until ${formatReceiptDate(input.endsAt)}.`,
    heading: "Subscription confirmed ✅",
    bodyHtml: `<p style="margin:0;">${escapeHtml(greeting)}</p><p style="margin:12px 0 18px 0;">Thank you for your payment. Your <strong>Tech Genius JAMB Practice</strong> subscription is confirmed.</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4faff;border:1px solid #d7e9f7;border-radius:14px;font-size:15px;"><tr><td style="padding:12px 16px;border-bottom:1px solid #e0eef9;color:#5b7a90;">Plan</td><td style="padding:12px 16px;border-bottom:1px solid #e0eef9;text-align:right;"><strong>${escapeHtml(plan)}</strong></td></tr><tr><td style="padding:12px 16px;border-bottom:1px solid #e0eef9;color:#5b7a90;">Subscription period</td><td style="padding:12px 16px;border-bottom:1px solid #e0eef9;text-align:right;"><strong>${escapeHtml(period)}</strong></td></tr><tr><td style="padding:12px 16px;border-bottom:1px solid #e0eef9;color:#5b7a90;">Amount paid</td><td style="padding:12px 16px;border-bottom:1px solid #e0eef9;text-align:right;"><strong>${escapeHtml(amount)}</strong></td></tr><tr><td style="padding:12px 16px;border-bottom:1px solid #e0eef9;color:#5b7a90;">Payment reference</td><td style="padding:12px 16px;border-bottom:1px solid #e0eef9;text-align:right;">${escapeHtml(input.reference)}</td></tr><tr><td style="padding:12px 16px;border-bottom:1px solid #e0eef9;color:#5b7a90;">Date</td><td style="padding:12px 16px;border-bottom:1px solid #e0eef9;text-align:right;">${escapeHtml(date)}</td></tr></table><p style="margin:18px 0 0 0;"><strong>How to use it:</strong> Sign in to your account and practise — access is account-based, no code needed.</p><p style="margin:12px 0 0 0;">Your subscription runs until <strong>${escapeHtml(formatReceiptDate(input.endsAt))}</strong>. You can extend it from your account page before it runs out.</p>`,
    cta: { label: "Start practising →", url: SITE_URL },
  });

  return { subject, text, html };
}

/**
 * Sends the receipt email. With no transporter given, one is
 * built by ./mailTransport — Resend when RESEND_API_KEY is set,
 * Gmail when it is not; when neither is set the send is skipped
 * ({sent: false, reason: "not-configured"}) without throwing. A
 * transporter can be injected (tests do this). A failed send
 * throws — the caller (sendSubscriptionReceiptOnce) handles it.
 */
export async function sendSubscriptionReceiptEmail(
  input: SubscriptionReceiptInput,
  transporter?: Transporter,
): Promise<SendReceiptResult> {
  const mail = transporter
    ? { transporter, from: SUBSCRIPTION_RECEIPT_FROM }
    : createMailTransport(SUBSCRIPTION_RECEIPT_FROM);
  if (!mail) return { sent: false, reason: "not-configured" };
  const { subject, text, html } = buildSubscriptionReceipt(input);
  await mail.transporter.sendMail({
    from: mail.from,
    to: input.studentEmail,
    subject,
    text,
    html,
  });
  return { sent: true };
}

/** What sendSubscriptionReceiptOnce claims on: one payment, by reference. */
export type SubscriptionReceiptDetails = SubscriptionReceiptInput & {
  /** Claim by this payment's Paystack reference. */
  reference: string;
};

/**
 * Sends the receipt exactly once per payment. The claim is
 * atomic: updateMany sets receiptSentAt only while it is still
 * null, so a second caller (the webhook after the verify route,
 * or a repeat webhook) claims 0 rows and returns "already-sent"
 * without sending. A failed send releases the claim, so a later
 * attempt retries. This never throws — the subscription is
 * already granted, and a failed receipt must not break the
 * payment response. Errors are logged server-side without the
 * reference.
 */
export async function sendSubscriptionReceiptOnce(
  db: SubscriptionReceiptStore,
  details: SubscriptionReceiptDetails,
  transporter?: Transporter,
): Promise<SendReceiptResult> {
  const release = () =>
    db.payment
      .updateMany({
        where: { reference: details.reference },
        data: { receiptSentAt: null },
      })
      .catch(() => {});
  let claimed = false;
  try {
    const result = await db.payment.updateMany({
      where: { reference: details.reference, receiptSentAt: null },
      data: { receiptSentAt: new Date() },
    });
    if (result.count === 0) return { sent: false, reason: "already-sent" };
    claimed = true;
    const sent = await sendSubscriptionReceiptEmail(details, transporter);
    if (sent.sent) return { sent: true };
    // Not configured (or another non-throwing failure): release the
    // claim so a later attempt retries once the credentials are set.
    await release();
    return sent;
  } catch (err) {
    if (claimed) await release();
    // Never the reference, never the password — only the fact it failed.
    console.error("subscription receipt: could not send receipt", err);
    return { sent: false, reason: "send-failed" };
  }
}
