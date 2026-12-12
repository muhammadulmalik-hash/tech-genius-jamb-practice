/**
 * Shareable score card (Phase 1, spec §2.11) — pure helpers.
 *
 * Turns a finished attempt's result into a designed card the
 * student can share (WhatsApp status, Facebook) or download as
 * an image. Every card carries Tech Genius branding and a UTM
 * link back to the site, so a proud student's post is also an
 * advert. Link only: no referral reward is granted here (that
 * is deferred and needs its own owner decision).
 *
 * Privacy: the card is built only from the student's own
 * result already shown on the results page — score, subject
 * breakdown, date. No name or email is included (the results
 * page shows neither), and nothing is sent to a server: the
 * image is generated in the browser from an SVG string.
 */

export interface ScoreCardSubject {
  name: string;
  /** Subject score out of 100, like the real JAMB. */
  score: number;
  correct: number;
  total: number;
}

export interface ScoreCardData {
  /** e.g. "JAMB Mock Exam" or a practice title. */
  title: string;
  totalScore: number;
  /** 400 for a mock, 100 for single-subject practice. */
  totalPossible: number;
  subjects: ScoreCardSubject[];
  /** When the attempt finished. */
  date: Date;
  username?: string;
  photoDataUrl?: string;
}

export const SCORE_CARD_SITE_URL = "https://techgeniusjambpractice.com";

/** The link every shared card carries, tagged for attribution. */
export function buildScoreCardUrl(siteUrl: string = SCORE_CARD_SITE_URL): string {
  const url = new URL(siteUrl);
  url.searchParams.set("utm_source", "score-card");
  url.searchParams.set("utm_medium", "share");
  url.searchParams.set("utm_campaign", "jamb-practice");
  return url.toString();
}

/** "330 / 400" — scores are whole numbers, clamped to the range. */
export function formatScore(totalScore: number, totalPossible: number): string {
  const possible = Math.max(0, Math.round(totalPossible));
  const score = Math.min(possible, Math.max(0, Math.round(totalScore)));
  return `${score} / ${possible}`;
}

/** Percentage correct-equivalent of the total, 0–100 whole. */
export function scorePercent(totalScore: number, totalPossible: number): number {
  if (totalPossible <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((totalScore / totalPossible) * 100)));
}

/** A short line of encouragement matched to the score band. */
export function scoreBandLine(totalScore: number, totalPossible: number): string {
  const pct = scorePercent(totalScore, totalPossible);
  if (pct >= 75) return "Outstanding — keep this standard!";
  if (pct >= 62) return "Strong score — almost there!";
  if (pct >= 50) return "Good progress — keep pushing!";
  if (pct >= 38) return "Building up — every mock counts!";
  return "Every expert started somewhere — keep practising!";
}

/** "12 December 2026" — plain, unambiguous on a shared card. */
export function formatCardDate(date: Date): string {
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/**
 * The text that travels with the card. Features only, no price,
 * no cost claims — same rule as every other public post.
 */
export function buildShareText(data: ScoreCardData, url: string = buildScoreCardUrl()): string {
  const lines = [
    data.username ? `${data.username} scored ${formatScore(data.totalScore, data.totalPossible)} in ${data.title} on Tech Genius JAMB Practice!` : `I scored ${formatScore(data.totalScore, data.totalPossible)} in my ${data.title} on Tech Genius JAMB Practice!`,
    ...data.subjects.map((s) => `${s.name}: ${Math.round(s.score)}/100`),
    "Real JAMB past questions, full timed mocks and WAEC/GCE papers — practise the real way:",
    url,
  ];
  return lines.join("\n");
}

export function buildWhatsAppShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function buildFacebookShareUrl(url: string, text: string): string {
  const params = new URLSearchParams({ u: url, quote: text });
  return `https://www.facebook.com/sharer/sharer.php?${params.toString()}`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * The card as a standalone SVG (1080×1350, 4:5 portrait — fits
 * WhatsApp status and Facebook posts). Rendered to PNG in the
 * browser for download/share; no server image service, no new
 * dependency. System fonts only, so the SVG is self-contained.
 */
export function buildScoreCardSvg(data: ScoreCardData, url: string = buildScoreCardUrl()): string {
  const W = 1080;
  const H = 1350;
  const subjects = data.subjects.slice(0, 4);
  const rowTop = 760;
  const rowH = 92;
  const rows = subjects
    .map((s, i) => {
      const y = rowTop + i * rowH;
      const pct = Math.min(100, Math.max(0, Math.round(s.score)));
      const barW = Math.round((W - 240) * (pct / 100));
      return [
        `<text x="120" y="${y}" font-size="40" font-weight="700" fill="#ffffff">${escapeXml(s.name)}</text>`,
        `<text x="${W - 120}" y="${y}" font-size="40" font-weight="700" fill="#ffffff" text-anchor="end">${Math.round(s.score)}/100</text>`,
        `<rect x="120" y="${y + 18}" width="${W - 240}" height="16" rx="8" fill="#ffffff" opacity="0.25"/>`,
        `<rect x="120" y="${y + 18}" width="${barW}" height="16" rx="8" fill="#ffd166"/>`,
      ].join("");
    })
    .join("");
  const displayUrl = url.replace(/^https?:\/\//, "").split("?")[0];

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">`,
    `<stop offset="0" stop-color="#1287e4"/><stop offset="1" stop-color="#084e7e"/>`,
    `</linearGradient></defs>`,
    `<rect width="${W}" height="${H}" fill="url(#bg)"/>`,
    `<circle cx="${W - 80}" cy="60" r="260" fill="#ffffff" opacity="0.08"/>`,
    `<circle cx="40" cy="${H - 120}" r="220" fill="#ffffff" opacity="0.06"/>`,
    `<text x="120" y="150" font-family="Arial, Helvetica, sans-serif" font-size="44" font-weight="800" fill="#ffd166" letter-spacing="2">TECH GENIUS</text>`,
    `<text x="120" y="205" font-family="Arial, Helvetica, sans-serif" font-size="34" fill="#ffffff" opacity="0.9">JAMB Practice</text>`,
    ...(data.photoDataUrl ? [`<defs><clipPath id="avatarClip"><circle cx="180" cy="300" r="60"/></clipPath></defs><image href="${data.photoDataUrl}" x="120" y="240" width="120" height="120" preserveAspectRatio="xMidYMid slice" clip-path="url(#avatarClip)"/><circle cx="180" cy="300" r="60" fill="none" stroke="#ffd166" stroke-width="6"/>`] : []),
    ...(data.username ? [`<text x="${data.photoDataUrl ? 270 : 120}" y="292" font-family="Arial, Helvetica, sans-serif" font-size="46" font-weight="800" fill="#ffffff">${escapeXml(data.username)}</text>`] : []),
    `<text x="${data.photoDataUrl ? 270 : 120}" y="${data.username ? 345 : 320}" font-family="Arial, Helvetica, sans-serif" font-size="42" fill="#ffffff" opacity="0.9">${escapeXml(data.title)}</text>`,
    `<text x="120" y="560" font-family="Arial, Helvetica, sans-serif" font-size="230" font-weight="800" fill="#ffffff">${Math.min(data.totalPossible, Math.max(0, Math.round(data.totalScore)))}<tspan font-size="90" fill="#ffffff" opacity="0.7"> / ${Math.round(data.totalPossible)}</tspan></text>`,
    `<text x="120" y="645" font-family="Arial, Helvetica, sans-serif" font-size="42" font-weight="700" fill="#ffd166">${escapeXml(scoreBandLine(data.totalScore, data.totalPossible))}</text>`,
    `<g font-family="Arial, Helvetica, sans-serif">${rows}</g>`,
    `<text x="120" y="${H - 150}" font-family="Arial, Helvetica, sans-serif" font-size="34" fill="#ffffff" opacity="0.85">${escapeXml(formatCardDate(data.date))}</text>`,
    `<text x="120" y="${H - 90}" font-family="Arial, Helvetica, sans-serif" font-size="38" font-weight="700" fill="#ffffff">${escapeXml(displayUrl)}</text>`,
    `</svg>`,
  ].join("");
}

/** File name for the downloaded/shared image. */
export function scoreCardFileName(data: ScoreCardData): string {
  const stamp = data.date.toISOString().slice(0, 10);
  return `tech-genius-score-${Math.round(data.totalScore)}-of-${Math.round(data.totalPossible)}-${stamp}.png`;
}
