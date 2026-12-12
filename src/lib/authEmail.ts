/**
 * Account emails — SERVER ONLY.
 *
 * The verification code sent at sign-up, the sign-in code sent
 * on every email + password sign-in, and the password-reset
 * link. Same mail setup as the subscription receipts: Resend
 * from no-reply@techgeniusjambpractice.com when RESEND_API_KEY
 * is set, Gmail SMTP from techgenius872@gmail.com otherwise
 * (see ./mailTransport). Until either is set, sending is
 * skipped and the caller is told — nothing throws, so a missing
 * mail setup never crashes a sign-up.
 *
 * A transporter can be injected (tests do this).
 */

import { type Transporter } from "nodemailer";
import { createMailTransport } from "./mailTransport";
import { emailCodeBox, renderBrandedEmail } from "./emailTemplate";

/** The sender the student sees on the Gmail fallback. */
export const AUTH_EMAIL_FROM = "Tech Genius JAMB Practice <techgenius872@gmail.com>";

/** Where the student signs in to practise. */
export const SITE_URL = "https://techgeniusjambpractice.com";

export type SendMailResult = { sent: true } | { sent: false; reason: string };

/** Sends the verification code email. "not-configured" when
 * neither Resend nor Gmail is set up. A failed send throws —
 * the caller decides what the student sees. */
export async function sendVerificationCodeEmail(
  email: string,
  code: string,
  minutesValid: number,
  transporter?: Transporter,
): Promise<SendMailResult> {
  const mail = transporter
    ? { transporter, from: AUTH_EMAIL_FROM }
    : createMailTransport(AUTH_EMAIL_FROM);
  if (!mail) return { sent: false, reason: "not-configured" };
  const { subject, text, html } = buildVerificationEmail(code, minutesValid);
  await mail.transporter.sendMail({ from: mail.from, to: email, subject, text, html });
  return { sent: true };
}

/** Sends the sign-in code email — the code a student enters
 * after a correct password at sign-in. Same setup and rules as
 * the sign-up code email; only the wording is for signing in.
 * "not-configured" when neither Resend nor Gmail is set up. A
 * failed send throws — the caller decides what the student
 * sees. */
export async function sendSigninCodeEmail(
  email: string,
  code: string,
  minutesValid: number,
  transporter?: Transporter,
): Promise<SendMailResult> {
  const mail = transporter
    ? { transporter, from: AUTH_EMAIL_FROM }
    : createMailTransport(AUTH_EMAIL_FROM);
  if (!mail) return { sent: false, reason: "not-configured" };
  const { subject, text, html } = buildSigninCodeEmail(code, minutesValid);
  await mail.transporter.sendMail({ from: mail.from, to: email, subject, text, html });
  return { sent: true };
}

/** Sends the password-reset email. "not-configured" when
 * neither Resend nor Gmail is set up. A failed send throws —
 * the caller decides what the student sees. */
export async function sendPasswordResetEmail(
  email: string,
  resetUrl: string,
  minutesValid: number,
  transporter?: Transporter,
): Promise<SendMailResult> {
  const mail = transporter
    ? { transporter, from: AUTH_EMAIL_FROM }
    : createMailTransport(AUTH_EMAIL_FROM);
  if (!mail) return { sent: false, reason: "not-configured" };
  const { subject, text, html } = buildPasswordResetEmail(resetUrl, minutesValid);
  await mail.transporter.sendMail({ from: mail.from, to: email, subject, text, html });
  return { sent: true };
}

/**
 * Builds the verification email — subject, plain text and HTML —
 * from the 6-digit code. The code is the most prominent thing;
 * the expiry is stated plainly.
 */
export function buildVerificationEmail(code: string, minutesValid: number): {
  subject: string;
  text: string;
  html: string;
} {
  const subject = "Your Tech Genius JAMB Practice verification code";
  const text = `Hello,

Your verification code is:

${code}

Enter it on the verification page to confirm your email and finish creating your account. The code expires in ${minutesValid} minutes.

If you did not create a Tech Genius JAMB Practice account, ignore this email.

— Tech Genius JAMB Practice
techgenius872@gmail.com`;

  const html = renderBrandedEmail({
    preheader: `Your verification code is ${code} — it expires in ${minutesValid} minutes.`,
    heading: "Confirm your email ✉️",
    bodyHtml: `<p style="margin:0;">Hello,</p><p style="margin:12px 0 0 0;">Your verification code is:</p>${emailCodeBox(code)}<p style="margin:0;">Enter it on the verification page to confirm your email and finish creating your account. The code expires in <strong>${minutesValid} minutes</strong>.</p><p style="margin:16px 0 0 0;color:#5b7a90;">If you did not create a Tech Genius JAMB Practice account, ignore this email.</p>`,
  });

  return { subject, text, html };
}

/**
 * Builds the sign-in code email — subject, plain text and HTML —
 * from the 6-digit code. Same shape as the sign-up verification
 * email; the wording is for signing in, not creating an account,
 * so a student signing in never reads sign-up instructions.
 */
export function buildSigninCodeEmail(code: string, minutesValid: number): {
  subject: string;
  text: string;
  html: string;
} {
  const subject = "Your Tech Genius JAMB Practice sign-in code";
  const text = `Hello,

Your sign-in code is:

${code}

Enter it on the sign-in page to finish signing in to your Tech Genius JAMB Practice account. The code expires in ${minutesValid} minutes.

If you did not try to sign in, ignore this email.

— Tech Genius JAMB Practice
techgenius872@gmail.com`;

  const html = renderBrandedEmail({
    preheader: `Your sign-in code is ${code} — it expires in ${minutesValid} minutes.`,
    heading: "Finish signing in 🔐",
    bodyHtml: `<p style="margin:0;">Hello,</p><p style="margin:12px 0 0 0;">Your sign-in code is:</p>${emailCodeBox(code)}<p style="margin:0;">Enter it on the sign-in page to finish signing in to your Tech Genius JAMB Practice account. The code expires in <strong>${minutesValid} minutes</strong>.</p><p style="margin:16px 0 0 0;color:#5b7a90;">If you did not try to sign in, ignore this email.</p>`,
  });

  return { subject, text, html };
}

/**
 * Builds the password-reset email — subject, plain text and HTML —
 * from the reset link. The link is the most prominent thing; the
 * expiry is stated plainly.
 */
export function buildPasswordResetEmail(resetUrl: string, minutesValid: number): {
  subject: string;
  text: string;
  html: string;
} {
  const subject = "Reset your Tech Genius JAMB Practice password";
  const text = `Hello,

Someone asked to reset the password for your Tech Genius JAMB Practice account. Follow this link to choose a new one:

${resetUrl}

The link expires in ${minutesValid} minutes and can only be used once. After you reset your password, you will be signed out on every device.

If you did not ask for this, ignore this email — your password stays as it is.

— Tech Genius JAMB Practice
techgenius872@gmail.com`;

  const html = renderBrandedEmail({
    preheader: "Choose a new password for your Tech Genius JAMB Practice account.",
    heading: "Reset your password 🔑",
    bodyHtml: `<p style="margin:0;">Hello,</p><p style="margin:12px 0 0 0;">Someone asked to reset the password for your Tech Genius JAMB Practice account. Tap the button below to choose a new one.</p><p style="margin:16px 0 0 0;">The link expires in <strong>${minutesValid} minutes</strong> and can only be used once. After you reset your password, you will be signed out on every device.</p><p style="margin:16px 0 0 0;color:#5b7a90;">If you did not ask for this, ignore this email — your password stays as it is.</p><p style="margin:16px 0 0 0;font-size:13px;word-break:break-all;">Button not working? Open this link: <a href="${resetUrl}" style="color:#0284c7;">${resetUrl}</a></p>`,
    cta: { label: "Choose a new password →", url: resetUrl },
  });

  return { subject, text, html };
}
