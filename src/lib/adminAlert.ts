import type { Transporter } from "nodemailer";
import { adminAlertEmail } from "./admin";
import { createMailTransport } from "./mailTransport";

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
  return { subject, text };
}

/** Best-effort: never throws, so a mail failure cannot break reporting. */
export async function sendFlagAlertEmail(flag: FlagAlert, transporter?: Transporter): Promise<boolean> {
  try {
    const mail = transporter ? { transporter, from: FROM } : createMailTransport(FROM);
    if (!mail) return false;
    const { subject, text } = buildFlagAlertEmail(flag);
    await mail.transporter.sendMail({ from: mail.from, to: adminAlertEmail(), subject, text });
    return true;
  } catch { return false; }
}
