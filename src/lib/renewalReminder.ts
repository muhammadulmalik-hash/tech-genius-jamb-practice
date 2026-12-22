/**
 * Subscription-expiry renewal reminders — SERVER ONLY.
 *
 * A student whose paid access is about to end gets two emails:
 * - "two-days": when the subscription ends in more than 24 hours
 *   and at most 48 hours (the daily cron run two days out).
 * - "expiry": when it ends within the next 24 hours, with a
 *   two-day catch-up after expiry so one missed cron run does
 *   not lose the reminder. Long-expired subscriptions get
 *   nothing.
 *
 * Only the student's LATEST subscription row counts. Renewing
 * early stacks a new row starting where the old one ends, so an
 * older row's endsAt falling in a reminder window means the
 * student already renewed — reminding then would be wrong.
 *
 * No duplicates, even under concurrent cron runs: each reminder
 * is claimed by creating a SubscriptionRenewalReminder row with
 * a unique (userId, endsAt, stage) constraint before sending.
 * The claim loser sees the unique violation and skips. A failed
 * send deletes its claim, so the next run retries; a claim left
 * unsent for over 30 minutes (crashed run) can be reclaimed.
 * Once sentAt is set, that stage for that period never resends.
 * Renewing creates a new endsAt, so the new period gets its own
 * reminders.
 *
 * Owner/admin accounts and example.com test addresses are
 * excluded. Mail goes through ./mailTransport (Resend when
 * RESEND_API_KEY is set, Gmail otherwise), so Resend's
 * suppression handling applies on that path; a send error
 * releases the claim and is retried on the next run, bounded
 * by the reminder windows above.
 *
 * Features only — no prices. The subscribe page shows plans.
 * Renewing early stacks days, and the email says so.
 */

import { timingSafeEqual } from "node:crypto";
import { type Transporter } from "nodemailer";
import { createMailTransport } from "./mailTransport";
import { emailFeatureRow, escapeEmailHtml, renderBrandedEmail } from "./emailTemplate";

/** The sender the student sees on the Gmail fallback. */
export const RENEWAL_EMAIL_FROM =
  "Tech Genius JAMB Practice <techgenius872@gmail.com>";

export const RENEWAL_URL =
  "https://techgeniusjambpractice.com/subscribe?utm_source=email&utm_medium=renewal-reminder&utm_campaign=subscription-expiry";

const DAY_MS = 24 * 60 * 60 * 1000;
/** An unsent claim older than this belongs to a crashed run. */
export const STALE_CLAIM_MS = 30 * 60 * 1000;

export type RenewalStage = "two-days" | "expiry";

/**
 * Which reminder (if any) is due for a subscription ending at
 * `endsAt`, judged at `now`. Windows are 24 hours wide so the
 * once-daily cron always lands inside one; the expiry stage
 * keeps a two-day catch-up after endsAt.
 */
export function renewalStageFor(endsAt: Date, now: Date): RenewalStage | null {
  const diff = endsAt.getTime() - now.getTime();
  if (diff > DAY_MS && diff <= 2 * DAY_MS) return "two-days";
  if (diff <= DAY_MS && diff > -2 * DAY_MS) return "expiry";
  return null;
}

/** Owner/test addresses never get renewal reminders. */
export function isExcludedFromRenewal(
  email: string,
  excludedEmails: Iterable<string> = [],
): boolean {
  const normalised = email.trim().toLowerCase();
  if (!normalised.includes("@")) return true;
  if (normalised.endsWith("@example.com") || normalised.endsWith("@example.org")) {
    return true;
  }
  for (const excluded of excludedEmails) {
    if (excluded.trim().toLowerCase() === normalised) return true;
  }
  return false;
}

/** "Wednesday, 23 December 2026" in Nigerian time. */
export function formatExpiryDate(endsAt: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(endsAt);
}

export type RenewalEmailInput = {
  studentName: string;
  stage: RenewalStage;
  endsAt: Date;
  now: Date;
};

/**
 * Builds the reminder email. Features only, no prices; states
 * that renewing early stacks days on top of what is left.
 */
export function buildRenewalEmail(input: RenewalEmailInput): {
  subject: string;
  text: string;
  html: string;
} {
  const date = formatExpiryDate(input.endsAt);
  const ended = input.endsAt.getTime() <= input.now.getTime();
  const firstName = input.studentName.trim().split(/\s+/)[0] ?? "";
  const greeting = firstName ? `Hello ${firstName},` : "Hello,";

  const subject = ended
    ? "Your Tech Genius subscription has ended — renew to keep practising"
    : input.stage === "two-days"
      ? `Your Tech Genius subscription ends on ${date}`
      : `Your Tech Genius subscription ends soon — ${date}`;

  const lead = ended
    ? `Your Tech Genius JAMB Practice subscription ended on ${date}. Renew now and your full access starts again straight away.`
    : input.stage === "two-days"
      ? `Your Tech Genius JAMB Practice subscription ends on ${date} — about two days from now.`
      : `Your Tech Genius JAMB Practice subscription ends on ${date} — within the next day.`;

  const stacking = ended
    ? "Renewing restarts your access immediately, for the full length of the plan you choose."
    : "Renewing early loses nothing: the new days are added on top of the days you still have left, so your access simply continues.";

  const text = `${greeting}

${lead}

${stacking}

Keep everything going:
- Full mock exams in the real JAMB format — 180 questions, 2 hours, scored out of 400.
- Practice by subject and topic across 26 subjects, with instant results.
- WAEC/GCE past papers, flashcards and offline packs.

Renew here: ${RENEWAL_URL}

If you ever need help, write to us at techgenius872@gmail.com.

— Tech Genius JAMB Practice
techgenius872@gmail.com`;

  const html = renderBrandedEmail({
    preheader: ended
      ? "Renew to restart your full mocks, practice and offline packs."
      : `Your access ends on ${date}. Renewing early stacks days — you lose nothing.`,
    heading: ended ? "Your subscription has ended" : "Your subscription is ending soon",
    bodyHtml: `<p style="margin:0;">${escapeEmailHtml(greeting)}</p><p style="margin:12px 0 18px 0;">${escapeEmailHtml(lead)}</p><p style="margin:0 0 18px 0;"><strong>${escapeEmailHtml(stacking)}</strong></p>${emailFeatureRow("⏱️", "Full mock exams", "The real JAMB format — 180 questions, 2 hours, scored out of 400.")}${emailFeatureRow("📚", "Practice by subject and topic", "26 subjects with instant results after every set.")}${emailFeatureRow("📥", "WAEC/GCE papers and offline packs", "Keep practising anywhere, even without internet.")}<p style="margin:16px 0 0 0;color:#5b7a90;">If you ever need help, write to us at <a href="mailto:techgenius872@gmail.com" style="color:#0284c7;">techgenius872@gmail.com</a>.</p>`,
    cta: { label: "Renew my subscription →", url: RENEWAL_URL },
  });

  return { subject, text, html };
}

/** One candidate subscription row with its student. */
export type RenewalCandidate = {
  id: string;
  userId: string;
  endsAt: Date;
  user: { name: string; email: string };
};

type ReminderRow = {
  id: string;
  claimedAt: Date;
  sentAt: Date | null;
};

/** The smallest database surface the reminder run needs. */
export interface RenewalReminderStore {
  subscription: {
    findMany(args: {
      where: {
        endsAt: { gt: Date; lte?: Date };
        userId?: { in: string[] };
      };
      select: {
        id: true;
        userId: true;
        endsAt: true;
        user: { select: { name: true; email: true } };
      };
    }): Promise<RenewalCandidate[]>;
  };
  subscriptionRenewalReminder: {
    create(args: {
      data: {
        userId: string;
        subscriptionId: string;
        endsAt: Date;
        stage: string;
        claimedAt: Date;
      };
    }): Promise<ReminderRow>;
    findFirst(args: {
      where: { userId: string; endsAt: Date; stage: string };
    }): Promise<ReminderRow | null>;
    updateMany(args: {
      where: { id: string; sentAt: null; claimedAt: { lt: Date } };
      data: { claimedAt: Date };
    }): Promise<{ count: number }>;
    update(args: {
      where: { id: string };
      data: { sentAt: Date };
    }): Promise<ReminderRow>;
    delete(args: { where: { id: string } }): Promise<ReminderRow>;
  };
}

export type RenewalRunResult = {
  checked: number;
  sent: number;
  skippedAlreadySent: number;
  skippedInProgress: number;
  skippedExcluded: number;
  failed: number;
};

function isUniqueViolation(err: unknown): boolean {
  const code = (err as { code?: unknown })?.code;
  if (code === "P2002") return true;
  return err instanceof Error && /unique/i.test(err.message);
}

async function sendOne(
  mail: { transporter: Transporter; from: string },
  candidate: RenewalCandidate,
  stage: RenewalStage,
  now: Date,
): Promise<void> {
  const { subject, text, html } = buildRenewalEmail({
    studentName: candidate.user.name,
    stage,
    endsAt: candidate.endsAt,
    now,
  });
  await mail.transporter.sendMail({
    from: mail.from,
    to: candidate.user.email,
    subject,
    text,
    html,
  });
}

/**
 * One reminder run: find subscriptions in a reminder window,
 * keep only each student's latest period, claim and send.
 * Safe to run concurrently and to re-run — claims and sentAt
 * make every (student, period, stage) send at most once, and
 * failures release their claim for the next run.
 */
export async function runRenewalReminders(
  db: RenewalReminderStore,
  options: {
    now?: Date;
    excludedEmails?: Iterable<string>;
    transporter?: Transporter;
  } = {},
): Promise<RenewalRunResult> {
  const now = options.now ?? new Date();
  const result: RenewalRunResult = {
    checked: 0,
    sent: 0,
    skippedAlreadySent: 0,
    skippedInProgress: 0,
    skippedExcluded: 0,
    failed: 0,
  };

  const windowStart = new Date(now.getTime() - 2 * DAY_MS);
  const windowEnd = new Date(now.getTime() + 2 * DAY_MS);
  const candidates = await db.subscription.findMany({
    where: { endsAt: { gt: windowStart, lte: windowEnd } },
    select: {
      id: true,
      userId: true,
      endsAt: true,
      user: { select: { name: true, email: true } },
    },
  });
  if (candidates.length === 0) return result;

  // A candidate only counts if it is the student's latest
  // period: a later endsAt means they already renewed (stacked).
  const userIds = [...new Set(candidates.map((c) => c.userId))];
  const allRows = await db.subscription.findMany({
    where: { endsAt: { gt: windowStart }, userId: { in: userIds } },
    select: {
      id: true,
      userId: true,
      endsAt: true,
      user: { select: { name: true, email: true } },
    },
  });
  const latestByUser = new Map<string, RenewalCandidate>();
  for (const row of allRows) {
    const current = latestByUser.get(row.userId);
    if (!current || row.endsAt.getTime() > current.endsAt.getTime()) {
      latestByUser.set(row.userId, row);
    }
  }

  const mail = options.transporter
    ? { transporter: options.transporter, from: RENEWAL_EMAIL_FROM }
    : createMailTransport(RENEWAL_EMAIL_FROM);

  for (const candidate of latestByUser.values()) {
    const stage = renewalStageFor(candidate.endsAt, now);
    if (!stage) continue;
    result.checked++;

    if (isExcludedFromRenewal(candidate.user.email, options.excludedEmails)) {
      result.skippedExcluded++;
      continue;
    }
    if (!mail) {
      // Not configured: claim nothing, lose nothing — the next
      // run after credentials are set still sends in-window.
      result.failed++;
      continue;
    }

    let claim: ReminderRow;
    try {
      claim = await db.subscriptionRenewalReminder.create({
        data: {
          userId: candidate.userId,
          subscriptionId: candidate.id,
          endsAt: candidate.endsAt,
          stage,
          claimedAt: now,
        },
      });
    } catch (err) {
      if (!isUniqueViolation(err)) {
        result.failed++;
        continue;
      }
      const existing = await db.subscriptionRenewalReminder.findFirst({
        where: { userId: candidate.userId, endsAt: candidate.endsAt, stage },
      });
      if (!existing) {
        result.failed++;
        continue;
      }
      if (existing.sentAt) {
        result.skippedAlreadySent++;
        continue;
      }
      // Unsent claim: fresh means another run is sending now;
      // stale means that run crashed — reclaim it atomically.
      const reclaimed = await db.subscriptionRenewalReminder.updateMany({
        where: {
          id: existing.id,
          sentAt: null,
          claimedAt: { lt: new Date(now.getTime() - STALE_CLAIM_MS) },
        },
        data: { claimedAt: now },
      });
      if (reclaimed.count === 0) {
        result.skippedInProgress++;
        continue;
      }
      claim = { ...existing, claimedAt: now };
    }

    try {
      await sendOne(mail, candidate, stage, now);
    } catch (err) {
      // Release the claim so the next run retries. Never log
      // the student's email address.
      await db.subscriptionRenewalReminder
        .delete({ where: { id: claim.id } })
        .catch(() => {});
      console.error("renewal reminder: could not send reminder", err);
      result.failed++;
      continue;
    }
    await db.subscriptionRenewalReminder.update({
      where: { id: claim.id },
      data: { sentAt: new Date() },
    });
    result.sent++;
  }

  return result;
}

/**
 * Cron endpoint authorisation, same pattern as the push
 * reminders endpoint: when CRON_SECRET is set in Vercel,
 * callers must send it as a Bearer token (Vercel Cron does
 * this automatically). Until it is set, only requests carrying
 * Vercel Cron's schedule header are accepted, so a plain
 * unauthenticated call is rejected; dedupe and the reminder
 * windows bound what a spoofed header could ever trigger
 * (the same email, once, inside its window). Setting
 * CRON_SECRET removes even that.
 */
export function isAuthorizedCronRequest(
  headers: { get(name: string): string | null },
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const secret = env.CRON_SECRET;
  if (secret) {
    const presented = headers.get("authorization") ?? "";
    const expected = `Bearer ${secret}`;
    const a = Buffer.from(presented);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  }
  return Boolean(headers.get("x-vercel-cron-schedule"));
}
