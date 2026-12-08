/**
 * Mail transport — SERVER ONLY.
 *
 * Every student email (verification codes, password resets,
 * subscription receipts, welcomes) goes through one transport
 * picked here, so the choice lives in exactly one place:
 *
 * - Resend (smtp.resend.com) when RESEND_API_KEY is set. The
 *   mail is sent from the brand's own domain,
 *   no-reply@techgeniusjambpractice.com, with the domain's
 *   SPF/DKIM/DMARC behind it — that is what keeps the mail out
 *   of the student's spam folder.
 * - Gmail SMTP (smtp.gmail.com) when RESEND_API_KEY is not set,
 *   exactly as before, from techgenius872@gmail.com.
 *
 * The Resend key is read only from process.env.RESEND_API_KEY —
 * it is never written in code. Resend's SMTP login is the fixed
 * user "resend" with the API key as the password.
 *
 * Sending through Resend uses its SMTP endpoint via the existing
 * nodemailer transport, so no new dependency is needed. Until
 * RESEND_API_KEY is set (in Vercel), everything sends through
 * Gmail exactly as today.
 */

import nodemailer, { type Transporter } from "nodemailer";

/** The sender the student sees on the Resend path — the brand's own domain. */
export const RESEND_FROM =
  "Tech Genius JAMB Practice <no-reply@techgeniusjambpractice.com>";

/** A ready-to-send mail setup: the transport and the sender for it. */
export type MailTransport = {
  transporter: Transporter;
  from: string;
};

/** Resend's SMTP transporter, or null when RESEND_API_KEY is not set. */
function createResendTransporter(): Transporter | null {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return null;
  return nodemailer.createTransport({
    host: "smtp.resend.com",
    port: 465,
    secure: true,
    auth: { user: "resend", pass: apiKey },
  });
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
 * The mail transport for a send. Resend wins when RESEND_API_KEY
 * is set (from the brand domain); otherwise Gmail, exactly as
 * before. `gmailFrom` is the sender kept for the Gmail fallback.
 * Null when neither is configured — the caller reports
 * "not-configured" and skips the send.
 */
export function createMailTransport(gmailFrom: string): MailTransport | null {
  const resend = createResendTransporter();
  if (resend) return { transporter: resend, from: RESEND_FROM };
  const gmail = createGmailTransporter();
  if (!gmail) return null;
  return { transporter: gmail, from: gmailFrom };
}
