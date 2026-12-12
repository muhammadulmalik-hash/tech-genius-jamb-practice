import type { Transporter } from "nodemailer";
import { adminAlertEmail } from "./admin";
import { createMailTransport } from "./mailTransport";
import { escapeEmailHtml, renderBrandedEmail } from "./emailTemplate";

const FROM = "Tech Genius JAMB Practice <techgenius872@gmail.com>";

export type FlagAlert = {
  subject: string; batch: number | null; questionId: string;
  reason: string; note: string | null; stemSnapshot: string | null;
  reporterName: string; reporterEmail: string;
};

export function buildFlagAlertEmail(flag: FlagAlert) {
  const subject = `⚑ Question flagged: ${flag.subject} ${flag.questionId} (${flag.reason})`;
  const text = [
    "A student flagged a question on Tech Genius JAMB Practice.",
    "",
    `Subject: ${flag.subject}${flag.batch ? ` (set ${flag.batch})` : ""}`,
    `Question ID: ${flag.questionId}`,
    `Reason: ${flag.reason}`,
    flag.note ? `Student note: ${flag.note}` : null,
    flag.stemSnapshot ? `Question: ${flag.stemSnapshot}` : null,
    `Reported by: ${flag.reporterName} <${flag.reporterEmail}>`,
    "",
    "Open your secret admin address and check the Flagged section to review it.",
  ].filter(Boolean).join("\n");
  const rows: Array<[string, string]> = [
    ["Subject", `${flag.subject}${flag.batch ? ` (set ${flag.batch})` : ""}`],
    ["Question ID", flag.questionId],
    ["Reason", flag.reason],
    ...(flag.note ? [["Student note", flag.note] as [string, string]] : []),
    ...(flag.stemSnapshot ? [["Question", flag.stemSnapshot] as [string, string]] : []),
    ["Reported by", `${flag.reporterName} <${flag.reporterEmail}>`],
  ];
  const html = renderBrandedEmail({
    preheader: `${flag.subject} ${flag.questionId} — ${flag.reason}`,
    heading: "⚑ Question flagged",
    bodyHtml: `<p style="margin:0 0 18px 0;">A student flagged a question on Tech Genius JAMB Practice.</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4faff;border:1px solid #d7e9f7;border-radius:14px;font-size:15px;">${rows.map(([k, v]) => `<tr><td style="padding:12px 16px;border-bottom:1px solid #e0eef9;color:#5b7a90;white-space:nowrap;">${escapeEmailHtml(k)}</td><td style="padding:12px 16px;border-bottom:1px solid #e0eef9;">${escapeEmailHtml(v)}</td></tr>`).join("")}</table><p style="margin:18px 0 0 0;">Open your secret admin address and check the <strong>Flagged</strong> section to review it.</p>`,
  });
  return { subject, text, html };
}

/** Best-effort: never throws, so a mail failure cannot break reporting. */
export async function sendFlagAlertEmail(flag: FlagAlert, transporter?: Transporter): Promise<boolean> {
  try {
    const mail = transporter ? { transporter, from: FROM } : createMailTransport(FROM);
    if (!mail) return false;
    const { subject, text, html } = buildFlagAlertEmail(flag);
    await mail.transporter.sendMail({ from: mail.from, to: adminAlertEmail(), subject, text, html });
    return true;
  } catch { return false; }
}
