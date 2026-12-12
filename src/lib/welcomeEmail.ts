/**
 * Welcome emails — SERVER ONLY.
 *
 * Every new student gets one welcome email when they join:
 * - Email + password sign-ups: after they confirm the 6-digit
 *   verification code (see src/app/api/auth/verify/route.ts).
 * - Google sign-ins: only when the sign-in creates a brand-new
 *   account (see src/app/api/auth/google/callback/route.ts and
 *   .../google/app-exchange/route.ts). Linking Google to an
 *   existing account, or signing in again, sends nothing.
 *
 * One rule governs everything here, the same as for the
 * subscription receipts: a welcome is sent exactly once per
 * account. The User row carries `welcomeSentAt` (null until the
 * welcome is sent). sendWelcomeEmailOnce claims it with a single
 * atomic updateMany — only while welcomeSentAt is still null —
 * so two callers racing cannot both send.
 *
 * A failed welcome never breaks sign-in: sending is best-effort,
 * the claim is released on failure so a later attempt retries,
 * and errors are logged server-side.
 *
 * The email is features only — what the student can do and how
 * to start. It never states a price or a cost: the price is
 * shown on the subscribe page and the paywall, not here.
 *
 * The email comes from no-reply@techgeniusjambpractice.com
 * over Resend when RESEND_API_KEY is set, and from
 * techgenius872@gmail.com over Gmail SMTP otherwise (see
 * ./mailTransport). The credentials live in RESEND_API_KEY or
 * in GMAIL_USER and GMAIL_APP_PASSWORD — until either is set,
 * sending is skipped and the welcome is not claimed, so nothing
 * is lost: it will be sent on the next attempt once they are set.
 */

import { type Transporter } from "nodemailer";
import { createMailTransport } from "./mailTransport";
import { emailFeatureRow, escapeEmailHtml, renderBrandedEmail } from "./emailTemplate";

/** The sender the student sees on the Gmail fallback. */
export const WELCOME_EMAIL_FROM = "Tech Genius JAMB Practice <techgenius872@gmail.com>";

/** Where the student signs in to practise. */
export const SITE_URL = "https://techgeniusjambpractice.com";

/** Who the welcome goes to. */
export type WelcomeEmailInput = {
  studentName: string;
  studentEmail: string;
};

export type SendMailResult = { sent: true } | { sent: false; reason: string };

/** The smallest database surface sending a welcome needs. */
export interface WelcomeEmailStore {
  user: {
    updateMany(args: {
      where: {
        id?: string;
        /** Null claims only unclaimed rows; omitted when releasing a claim. */
        welcomeSentAt?: null;
      };
      data: { welcomeSentAt: Date | null };
    }): Promise<{ count: number }>;
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Builds the welcome email — subject, plain text and HTML — from
 * the student's name. The greeting uses the first name; the body
 * is features only (real JAMB format, 26 subjects, timed mocks,
 * practice by subject, instant results) and how to start. It
 * never states a price or a cost.
 */
export function buildWelcomeEmail(input: WelcomeEmailInput): {
  subject: string;
  text: string;
  html: string;
} {
  const subject = "Welcome to Tech Genius JAMB Practice";
  const firstName = input.studentName.trim().split(/\s+/)[0] ?? "";
  const greeting = firstName ? `Hello ${firstName},` : "Hello,";

  const text = `${greeting}

Welcome to Tech Genius JAMB Practice — your email is confirmed and your account is ready.

What you can do now:
- Take full mock exams in the real JAMB format — 180 questions, 2 hours, scored out of 400.
- Practise by subject across 26 subjects, including Use of English, Mathematics, Physics, Chemistry and Biology.
- See your results instantly after every mock exam and practice set.

How to start:
1. Go to ${SITE_URL}
2. Sign in and pick your course, then start a mock exam or practise a subject.

If you ever need help, write to us at techgenius872@gmail.com.

— Tech Genius JAMB Practice
techgenius872@gmail.com`;

  const html = renderBrandedEmail({
    preheader: "Your account is ready — full mocks, 26 subjects and instant results.",
    heading: "Welcome aboard 🎉",
    bodyHtml: `<p style="margin:0;">${escapeHtml(greeting)}</p><p style="margin:12px 0 18px 0;">Welcome to <strong>Tech Genius JAMB Practice</strong> — your email is confirmed and your account is ready.</p>${emailFeatureRow("⏱️", "Full mock exams", "The real JAMB format — 180 questions, 2 hours, scored out of 400.")}${emailFeatureRow("📚", "Practise by subject", "26 subjects, including Use of English, Mathematics, Physics, Chemistry and Biology.")}${emailFeatureRow("⚡", "Instant results", "See your results instantly after every mock exam and practice set.")}<p style="margin:18px 0 0 0;"><strong>How to start:</strong> sign in, pick your course, then start a mock exam or practise a subject.</p><p style="margin:16px 0 0 0;color:#5b7a90;">If you ever need help, write to us at <a href="mailto:techgenius872@gmail.com" style="color:#0284c7;">techgenius872@gmail.com</a>.</p>`,
    cta: { label: "Start practising →", url: SITE_URL },
  });

  return { subject, text, html };
}

/**
 * Sends the welcome email. With no transporter given, one is
 * built by ./mailTransport — Resend when RESEND_API_KEY is set,
 * Gmail when it is not; when neither is set the send is skipped
 * ({sent: false, reason: "not-configured"}) without throwing. A
 * transporter can be injected (tests do this). A failed send
 * throws — the caller (sendWelcomeEmailOnce) handles it.
 */
export async function sendWelcomeEmail(
  input: WelcomeEmailInput,
  transporter?: Transporter,
): Promise<SendMailResult> {
  const mail = transporter
    ? { transporter, from: WELCOME_EMAIL_FROM }
    : createMailTransport(WELCOME_EMAIL_FROM);
  if (!mail) return { sent: false, reason: "not-configured" };
  const { subject, text, html } = buildWelcomeEmail(input);
  await mail.transporter.sendMail({
    from: mail.from,
    to: input.studentEmail,
    subject,
    text,
    html,
  });
  return { sent: true };
}

/** What sendWelcomeEmailOnce claims on: one student, by user id. */
export type WelcomeEmailDetails = WelcomeEmailInput & {
  /** Claim by this student's id. */
  userId: string;
};

/**
 * Sends the welcome exactly once per account. The claim is
 * atomic: updateMany sets welcomeSentAt only while it is still
 * null, so a second caller claims 0 rows and returns
 * "already-sent" without sending. A failed send releases the
 * claim, so a later attempt retries. This never throws — a
 * failed welcome must not break sign-in. Errors are logged
 * server-side without the email address.
 */
export async function sendWelcomeEmailOnce(
  db: WelcomeEmailStore,
  details: WelcomeEmailDetails,
  transporter?: Transporter,
): Promise<SendMailResult> {
  const release = () =>
    db.user
      .updateMany({
        where: { id: details.userId },
        data: { welcomeSentAt: null },
      })
      .catch(() => {});
  let claimed = false;
  try {
    const result = await db.user.updateMany({
      where: { id: details.userId, welcomeSentAt: null },
      data: { welcomeSentAt: new Date() },
    });
    if (result.count === 0) return { sent: false, reason: "already-sent" };
    claimed = true;
    const sent = await sendWelcomeEmail(details, transporter);
    if (sent.sent) return { sent: true };
    // Not configured (or another non-throwing failure): release the
    // claim so a later attempt retries once the credentials are set.
    await release();
    return sent;
  } catch (err) {
    if (claimed) await release();
    // Never the email address — only the fact it failed.
    console.error("welcome email: could not send welcome", err);
    return { sent: false, reason: "send-failed" };
  }
}
