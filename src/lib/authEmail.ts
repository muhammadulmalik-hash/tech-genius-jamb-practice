/**
 * Account emails — SERVER ONLY.
 *
 * The verification code sent at sign-up and the password-reset
 * link. Same mail setup as the subscription receipts: Gmail SMTP
 * from techgenius872@gmail.com, credentials in GMAIL_USER and
 * GMAIL_APP_PASSWORD. Until they are set, sending is skipped and
 * the caller is told — nothing throws, so a missing mail setup
 * never crashes a sign-up.
 *
 * A transporter can be injected (tests do this).
 */

import nodemailer, { type Transporter } from "nodemailer";

/** The sender the student sees. */
export const AUTH_EMAIL_FROM = "Tech Genius JAMB Practice <techgenius872@gmail.com>";

/** Where the student signs in to practise. */
export const SITE_URL = "https://tech-genius-jamb-practice.vercel.app";

export type SendMailResult = { sent: true } | { sent: false; reason: string };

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

  const html = `<p>Hello,</p>
<p>Your verification code is:</p>
<p style="font-size: 28px; font-weight: bold; letter-spacing: 6px;">${code}</p>
<p>Enter it on the verification page to confirm your email and finish creating your account. The code expires in ${minutesValid} minutes.</p>
<p>If you did not create a Tech Genius JAMB Practice account, ignore this email.</p>
<p>— Tech Genius JAMB Practice<br><a href="mailto:techgenius872@gmail.com">techgenius872@gmail.com</a></p>`;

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

  const html = `<p>Hello,</p>
<p>Someone asked to reset the password for your Tech Genius JAMB Practice account. Follow this link to choose a new one:</p>
<p><a href="${resetUrl}">${resetUrl}</a></p>
<p>The link expires in ${minutesValid} minutes and can only be used once. After you reset your password, you will be signed out on every device.</p>
<p>If you did not ask for this, ignore this email — your password stays as it is.</p>
<p>— Tech Genius JAMB Practice<br><a href="mailto:techgenius872@gmail.com">techgenius872@gmail.com</a></p>`;

  return { subject, text, html };
}

/** Sends the verification code email. "not-configured" when the
 * Gmail credentials are not set. A failed send throws — the
 * caller decides what the student sees. */
export async function sendVerificationCodeEmail(
  email: string,
  code: string,
  minutesValid: number,
  transporter?: Transporter,
): Promise<SendMailResult> {
  const mailer = transporter ?? createGmailTransporter();
  if (!mailer) return { sent: false, reason: "not-configured" };
  const { subject, text, html } = buildVerificationEmail(code, minutesValid);
  await mailer.sendMail({ from: AUTH_EMAIL_FROM, to: email, subject, text, html });
  return { sent: true };
}

/** Sends the password-reset email. "not-configured" when the
 * Gmail credentials are not set. A failed send throws — the
 * caller decides what the student sees. */
export async function sendPasswordResetEmail(
  email: string,
  resetUrl: string,
  minutesValid: number,
  transporter?: Transporter,
): Promise<SendMailResult> {
  const mailer = transporter ?? createGmailTransporter();
  if (!mailer) return { sent: false, reason: "not-configured" };
  const { subject, text, html } = buildPasswordResetEmail(resetUrl, minutesValid);
  await mailer.sendMail({ from: AUTH_EMAIL_FROM, to: email, subject, text, html });
  return { sent: true };
}
