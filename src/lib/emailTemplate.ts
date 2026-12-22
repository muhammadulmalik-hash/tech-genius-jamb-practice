/**
 * Shared branded email design — SERVER ONLY (pure string builders).
 *
 * Every email the site sends (verification, sign-in code, password
 * reset, welcome, subscription receipt, admin flag alert, and any
 * future announcement) is wrapped in this one design so students
 * always see the same professional, colourful Tech Genius look:
 * gradient header with the logo, white card body, gold call-to-action
 * button, and a branded footer.
 *
 * Email-client rules honoured here:
 * - Table layout + inline styles only (no <style>, no flex/grid —
 *   Outlook and older clients strip or ignore them).
 * - Logo is an absolute https URL on the live domain.
 * - A hidden preheader controls the inbox preview line.
 * - Plain-text alternative is always sent alongside (callers do).
 */

export const EMAIL_SITE_URL = "https://techgeniusjambpractice.com";
export const EMAIL_LOGO_URL = `${EMAIL_SITE_URL}/images/tech-genius-logo.jpg`;
export const EMAIL_CONTACT = "techgenius872@gmail.com";
export const EMAIL_PHONE = "+234 913 471 1463";

export function escapeEmailHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export type BrandedEmailInput = {
  /** Inbox preview line (hidden in the body). */
  preheader: string;
  /** Big heading inside the card. */
  heading: string;
  /** Trusted body HTML (callers escape user data). */
  bodyHtml: string;
  /** Optional gold button. */
  cta?: { label: string; url: string };
  /** Optional small print under the button (e.g. unsubscribe). */
  footerNoteHtml?: string;
};

/** Wraps body HTML in the branded Tech Genius email design. */
export function renderBrandedEmail(input: BrandedEmailInput): string {
  const cta = input.cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px auto 4px auto;"><tr><td style="border-radius:999px;background:#f59e0b;background:linear-gradient(90deg,#f59e0b,#f97316);"><a href="${escapeEmailHtml(input.cta.url)}" style="display:inline-block;padding:14px 34px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:999px;">${escapeEmailHtml(input.cta.label)}</a></td></tr></table>`
    : "";
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeEmailHtml(input.heading)}</title></head>
<body style="margin:0;padding:0;background:#e8f2fb;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeEmailHtml(input.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#e8f2fb;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:20px;overflow:hidden;box-shadow:0 10px 30px rgba(2,64,120,0.18);">
<tr><td style="background:#075985;background:linear-gradient(120deg,#0369a1 0%,#0284c7 45%,#059669 100%);padding:26px 32px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="vertical-align:middle;"><img src="${EMAIL_LOGO_URL}" alt="Tech Genius logo" width="58" height="58" style="display:block;border-radius:14px;border:3px solid #fbbf24;"></td>
<td style="vertical-align:middle;padding-left:16px;font-family:Arial,Helvetica,sans-serif;">
<div style="font-size:23px;font-weight:bold;color:#ffffff;line-height:1.15;">Tech Genius JAMB Practice</div>
<div style="font-size:12px;letter-spacing:2px;color:#fde68a;font-weight:bold;">TECHNOLOGY. INNOVATION. EXCELLENCE.</div>
</td></tr></table>
</td></tr>
<tr><td style="height:6px;background:#f59e0b;background:linear-gradient(90deg,#f59e0b,#f97316,#059669,#0284c7);font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td style="padding:32px 36px 8px 36px;font-family:Arial,Helvetica,sans-serif;color:#12324a;">
<h1 style="margin:0 0 16px 0;font-size:26px;line-height:1.25;color:#075985;">${escapeEmailHtml(input.heading)}</h1>
<div style="font-size:16px;line-height:1.65;">${input.bodyHtml}</div>
${cta}
${input.footerNoteHtml ? `<p style="margin:18px 0 0 0;font-size:12px;line-height:1.6;color:#7d9bb3;">${input.footerNoteHtml}</p>` : ""}
</td></tr>
<tr><td style="padding:24px 36px 30px 36px;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:2px solid #e0eef9;"><tr><td style="padding-top:18px;font-size:13px;line-height:1.6;color:#5b7a90;">
<strong style="color:#075985;">Tech Genius JAMB Practice</strong><br>
<a href="${EMAIL_SITE_URL}" style="color:#0284c7;text-decoration:none;font-weight:bold;">techgeniusjambpractice.com</a> &nbsp;·&nbsp;
<a href="mailto:${EMAIL_CONTACT}" style="color:#0284c7;text-decoration:none;">${EMAIL_CONTACT}</a> &nbsp;·&nbsp; ${EMAIL_PHONE}
</td></tr></table>
</td></tr>
</table>
<div style="font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#7d9bb3;padding-top:16px;">Real JAMB past questions · WAEC/GCE past papers · Timed mocks · Offline packs</div>
</td></tr></table>
</body></html>`;
}

/** Big centred code box for verification / sign-in codes. */
export function emailCodeBox(code: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;"><tr><td align="center" style="background:#eff8ff;border:2px dashed #0284c7;border-radius:16px;padding:20px;font-size:36px;font-weight:bold;letter-spacing:10px;color:#075985;font-family:'Courier New',monospace;">${escapeEmailHtml(code)}</td></tr></table>`;
}

/** One colourful feature row (welcome / announcement emails). */
export function emailFeatureRow(emoji: string, title: string, detail: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px 0;background:#f4faff;border-left:5px solid #059669;border-radius:10px;"><tr><td style="padding:14px 16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#12324a;">${emoji} <strong style="color:#075985;">${escapeEmailHtml(title)}</strong><br>${escapeEmailHtml(detail)}</td></tr></table>`;
}

/**
 * Announcement email for registered students — features only, no
 * prices, no "free" claims (standing marketing rule). Draft-first:
 * build and preview this; sending needs the owner's go-ahead.
 */
export function buildAnnouncementEmail(): { subject: string; text: string; html: string } {
  const subject = "New on Tech Genius: check your JAMB level, flashcards, topic practice and offline packs";
  const features: Array<[string, string, string]> = [
    ["🎯", "Check your JAMB level", "See your projected score and the topic costing you the most marks."],
    ["🃏", "Flashcards", "Pick a subject, pick a topic, flip each card for the answer and explanation, and mark what you knew and what you are still learning."],
    ["📚", "Practice by topic", "One tap takes you straight into the exam room, with a syllabus tracker to follow your progress."],
    ["📖", "Wounds to Wings chapter by chapter", "Practise each chapter and track your progress."],
    ["📥", "Offline packs", "Download a pack from My Account or Practice, practise without internet, and your answers sync when you are back online."],
    ["🏆", "Score card, search and bookmarks", "Download and share your score card, and keep your practice organised."],
    ["🏫", "Centre room to track students", "Tutorial centres can track their students from the centre dashboard — students join with their centre's join code, and the centre follows each student's practice summary."],
    ["💝", "Loved ones can subscribe for you", "Just give out your parent progress link from My Account — a loved one can activate or extend your subscription from that link, with no account needed."],
  ];
  const text = `Hello,

New features are now live on Tech Genius JAMB Practice:

${features.map(([, t, d]) => `- ${t} — ${d}`).join("\n")}

Start here: ${EMAIL_SITE_URL}/check-your-level

Tech Genius
${EMAIL_PHONE}`;
  const html = renderBrandedEmail({
    preheader: "Check your JAMB level, flashcards, offline packs, centre tracking and loved-ones subscription are now live.",
    heading: "New features are live 🎉",
    bodyHtml: `<p style="margin:0 0 18px 0;">Hello,</p><p style="margin:0 0 18px 0;">New features are now live on <strong>Tech Genius JAMB Practice</strong>:</p>${features.map(([e, t, d]) => emailFeatureRow(e, t, d)).join("")}`,
    cta: { label: "Check my level →", url: `${EMAIL_SITE_URL}/check-your-level` },
  });
  return { subject, text, html };
}
