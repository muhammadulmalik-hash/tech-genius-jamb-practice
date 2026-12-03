/**
 * Subscription receipt emails — SERVER ONLY.
 *
 * When a student pays ₦3,000 for a month of JAMB Practice, they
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
 * The email comes from techgenius872@gmail.com over Gmail SMTP.
 * The credentials live in GMAIL_USER and GMAIL_APP_PASSWORD (an
 * app password, not the account password) — until they are set,
 * sending is skipped and the receipt is not claimed, so nothing is
 * lost: it will be sent on the next attempt once they are set.
 */

import nodemailer, { type Transporter } from "nodemailer";
import { formatNaira, getMonthlyPriceNgn, SUBSCRIPTION_DAYS } from "./pricing";

/** The sender the student sees. */
export const SUBSCRIPTION_RECEIPT_FROM =
  "Tech Genius JAMB Practice <techgenius872@gmail.com>";

/** Where the student signs in to practise. */
export const SITE_URL = "https://tech-genius-jamb-practice.vercel.app";

/** What a receipt carries. `amountKobo` is in kobo (₦1 = 100). */
export type SubscriptionReceiptInput = {
  studentName: string;
  studentEmail: string;
  /** Amount actually paid, in kobo. */
  amountKobo: number;
  /** The Paystack reference for this payment. */
  reference: string;
  /** The month this payment bought: startsAt → endsAt. */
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
export function subscriptionStartsAt(endsAt: Date): Date {
  return new Date(endsAt.getTime() - SUBSCRIPTION_DAYS * 24 * 60 * 60 * 1000);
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
  const plan = `${formatNaira(getMonthlyPriceNgn())}/month`;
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

  const html = `<p>${escapeHtml(greeting)}</p>
<p>Thank you for your payment. Your Tech Genius JAMB Practice subscription is confirmed.</p>
<table>
<tr><td>Plan:</td><td><strong>${escapeHtml(plan)}</strong></td></tr>
<tr><td>Subscription period:</td><td><strong>${escapeHtml(period)}</strong></td></tr>
<tr><td>Amount paid:</td><td><strong>${escapeHtml(amount)}</strong></td></tr>
<tr><td>Payment reference:</td><td>${escapeHtml(input.reference)}</td></tr>
<tr><td>Date:</td><td>${escapeHtml(date)}</td></tr>
</table>
<p>How to use it:</p>
<ol>
<li>Go to <a href="${SITE_URL}">${SITE_URL}</a></li>
<li>Sign in to your account and practise.</li>
</ol>
<p>Your subscription runs until ${escapeHtml(formatReceiptDate(input.endsAt))}. You can extend it from your account page before it runs out.</p>
<p>— Tech Genius JAMB Practice<br><a href="mailto:techgenius872@gmail.com">techgenius872@gmail.com</a></p>`;

  return { subject, text, html };
}

/** The Gmail SMTP transporter, or null when the credentials are not set. */
function createGmailTransporter(): Transporter | null {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) return null;
  return nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user, pass },
  });
}

/**
 * Sends the receipt email. With no transporter given, one is built
 * from GMAIL_USER and GMAIL_APP_PASSWORD; when either is missing
 * the send is skipped ({sent: false, reason: "not-configured"})
 * without throwing. A transporter can be injected (tests do this).
 * A failed send throws — the caller
 * (sendSubscriptionReceiptOnce) handles it.
 */
export async function sendSubscriptionReceiptEmail(
  input: SubscriptionReceiptInput,
  transporter?: Transporter,
): Promise<SendReceiptResult> {
  const mailer = transporter ?? createGmailTransporter();
  if (!mailer) return { sent: false, reason: "not-configured" };
  const { subject, text, html } = buildSubscriptionReceipt(input);
  await mailer.sendMail({
    from: SUBSCRIPTION_RECEIPT_FROM,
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
