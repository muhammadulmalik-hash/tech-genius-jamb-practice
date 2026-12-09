/**
 * The funnel readout — which marketing link brings students, and
 * how far each group gets.
 *
 * Stages, in order. Every stage is derived from rows the app
 * already writes; nothing new is logged, and no prices, paywall
 * logic or trial rules are touched:
 *
 * - signups: a User row exists.
 * - firstTest: the student pinned at least one ExamSession — they
 *   started a test (a test started but never submitted still
 *   creates a pin, so this counts starts, not finishes).
 * - tenReached: the student reached the 10-question point — either
 *   a free ExamSession whose viewedIndices hold 10 distinct stems
 *   (FREE_VIEW_LIMIT in ./examSession), or a finished Attempt with
 *   at least 10 answered questions (FREE_ANSWERS in ./jamb).
 * - paywallShown: the same event as tenReached. The subscribe
 *   prompt itself is not logged anywhere — it appears when the
 *   next question is opened after the free budget is exhausted —
 *   so reaching the 10-question point IS the measurable form of
 *   "the paywall was shown". The two columns therefore always
 *   agree; they are kept separate so the report reads in the
 *   funnel's own words.
 * - paid: the student holds at least one Subscription — a row
 *   exists only after the server verifies a Paystack payment.
 * - renewed: the student holds at least two Subscription rows.
 *   Every payment creates a new row (see grantSubscriptionFromPayment
 *   in ./subscription), so a second row is a second month.
 *
 * "Landing" is deliberately NOT a stage here: the app records no
 * landing event, and adding an open write endpoint just to count
 * visits would be a spam vector for a number Search Console
 * (clicks) and Clarity (sessions) already measure. The funnel
 * starts at signup — the first stage the database can prove.
 *
 * Grouping is by first-touch attribution (utm_source / utm_medium /
 * utm_campaign stored on the User row at sign-up — see
 * ./attribution). A null in any of the three fields reads as
 * "(direct)": the student arrived without a tagged link.
 *
 * Served by GET /api/admin/funnel (token-gated). The report is a
 * plain JSON object, so the owner can read it with curl or paste
 * it into a sheet.
 */

import { FREE_ANSWERS } from "./jamb";
import { FREE_VIEW_LIMIT } from "./examSession";
import { prisma } from "./prisma";

export type FunnelAttribution = {
  source: string;
  medium: string;
  campaign: string;
};

export type FunnelRates = {
  /** Share of signups that reached each stage (null when no signups). */
  firstTest: number | null;
  tenReached: number | null;
  paywallShown: number | null;
  paid: number | null;
  /** Share of payers who renewed (null when nobody paid). */
  renewedOfPaid: number | null;
};

export type FunnelRow = {
  attribution: FunnelAttribution;
  signups: number;
  firstTest: number;
  tenReached: number;
  paywallShown: number;
  paid: number;
  renewed: number;
  rates: FunnelRates;
};

export type FunnelReport = {
  from: string | null;
  to: string | null;
  generatedAt: string;
  /** All signups in range, whatever brought them. */
  totals: FunnelRow;
  /** One row per attribution group, most signups first. */
  rows: FunnelRow[];
};

export const DIRECT_LABEL = "(direct)";

function label(value: string | null): string {
  return value === null || value === "" ? DIRECT_LABEL : value;
}

function keyOf(attribution: FunnelAttribution): string {
  return `${attribution.source} / ${attribution.medium} / ${attribution.campaign}`;
}

function rate(part: number, whole: number): number | null {
  if (whole === 0) return null;
  return Math.round((part / whole) * 1000) / 1000;
}

function toRates(row: Omit<FunnelRow, "rates" | "attribution">): FunnelRates {
  return {
    firstTest: rate(row.firstTest, row.signups),
    tenReached: rate(row.tenReached, row.signups),
    paywallShown: rate(row.paywallShown, row.signups),
    paid: rate(row.paid, row.signups),
    renewedOfPaid: rate(row.renewed, row.paid),
  };
}

function emptyCounts(): Omit<FunnelRow, "rates" | "attribution"> {
  return {
    signups: 0,
    firstTest: 0,
    tenReached: 0,
    paywallShown: 0,
    paid: 0,
    renewed: 0,
  };
}

/** Distinct stems opened in one pinned test (a Json array). */
function countViewed(viewedIndices: unknown): number {
  return Array.isArray(viewedIndices) ? viewedIndices.length : 0;
}

/** Answered questions in a finished attempt: non-null entries in the answers array. */
function countAnswered(answers: unknown): number {
  if (!Array.isArray(answers)) return 0;
  return answers.filter((answer) => answer !== null && answer !== undefined).length;
}

/**
 * The funnel for signups in the range (both ends inclusive, either
 * end optional — omitted means unbounded). Returns null when the
 * account storage is not set up (DATABASE_URL is missing).
 */
export async function buildFunnelReport(range?: {
  from?: Date;
  to?: Date;
}): Promise<FunnelReport | null> {
  if (!prisma) return null;
  const where =
    range?.from || range?.to
      ? {
          createdAt: {
            ...(range.from ? { gte: range.from } : {}),
            ...(range.to ? { lte: range.to } : {}),
          },
        }
      : {};
  const users = await prisma.user.findMany({
    where,
    select: {
      utmSource: true,
      utmMedium: true,
      utmCampaign: true,
      examSessions: { select: { viewedIndices: true } },
      attempts: { select: { answers: true } },
      subscriptions: { select: { id: true } },
    },
  });

  const byKey = new Map<string, FunnelRow>();
  const totals: FunnelRow = {
    attribution: { source: "(all)", medium: "(all)", campaign: "(all)" },
    ...emptyCounts(),
    rates: { firstTest: null, tenReached: null, paywallShown: null, paid: null, renewedOfPaid: null },
  };

  for (const user of users) {
    const attribution: FunnelAttribution = {
      source: label(user.utmSource),
      medium: label(user.utmMedium),
      campaign: label(user.utmCampaign),
    };
    const key = keyOf(attribution);
    let row = byKey.get(key);
    if (!row) {
      row = { attribution, ...emptyCounts(), rates: toRates(emptyCounts()) };
      byKey.set(key, row);
    }
    const startedTest = user.examSessions.length > 0;
    const tenReached =
      user.examSessions.some((session) => countViewed(session.viewedIndices) >= FREE_VIEW_LIMIT) ||
      user.attempts.some((attempt) => countAnswered(attempt.answers) >= FREE_ANSWERS);
    const paid = user.subscriptions.length > 0;
    const renewed = user.subscriptions.length >= 2;

    for (const target of [row, totals]) {
      target.signups += 1;
      if (startedTest) target.firstTest += 1;
      if (tenReached) {
        target.tenReached += 1;
        // The paywall is shown on the next question after the free
        // budget is exhausted — reaching the point is the showing.
        target.paywallShown += 1;
      }
      if (paid) target.paid += 1;
      if (renewed) target.renewed += 1;
    }
  }

  for (const row of [totals, ...byKey.values()]) {
    row.rates = toRates(row);
  }
  const rows = [...byKey.values()].sort(
    (a, b) => b.signups - a.signups || keyOf(a.attribution).localeCompare(keyOf(b.attribution)),
  );
  return {
    from: range?.from ? range.from.toISOString() : null,
    to: range?.to ? range.to.toISOString() : null,
    generatedAt: new Date().toISOString(),
    totals,
    rows,
  };
}
