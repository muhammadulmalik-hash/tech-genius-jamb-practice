/**
 * Streak with mercy + specific nudges (Phase 2, competitor strategy §2.7).
 *
 * Pure functions only: nothing here sends a notification or an email,
 * reads the clock implicitly, or touches the database. A future
 * notification job asks `buildNudge` whether/what to send and does
 * the sending itself; the account page asks `computeStreak` what to
 * show. Keeping the rules pure is what makes the mercy rules below
 * testable day-by-day.
 *
 * The rules, adapted to Nigerian reality (shared phones, NEPA,
 * church/mosque days, travel) instead of imported gamification:
 *
 * - Any MEANINGFUL session counts: a drill, mistake cards, a mock,
 *   a WAEC paper, or subject practice. "Meaningful" means real work,
 *   not opening the app: at least MIN_ANSWERED answers, or at least
 *   MIN_MINUTES of study with at least one answer (a slow, careful
 *   session counts; an idle open tab does not).
 * - A streak FREEZE is earned weekly: the 4th active day in a
 *   Monday–Sunday week (Africa/Lagos) earns one freeze, banked up
 *   to MAX_FREEZE_BANK. A freeze is spent automatically on a missed
 *   day that would otherwise break a live streak, and that day
 *   counts toward the streak length. A freeze day is NOT an active
 *   day, so freezes cannot farm more freezes.
 * - Today never breaks a streak and never spends a freeze: the day
 *   is not over. The streak is "at risk" until a session lands.
 * - Nudges are specific (weakest topic + minutes + streak at stake),
 *   at most one per day, never in quiet hours (21:00–07:00 Lagos).
 */

export type SessionKind = "drill" | "cards" | "mock" | "waec" | "practice";

export interface StudySession {
  kind: SessionKind;
  /** Questions actually answered (not merely opened). */
  answeredCount: number;
  /** Minutes of study, when known. */
  minutes?: number;
  /** When the session happened. */
  at: Date;
}

/** Answers needed for a session to count toward the streak. */
export const MIN_ANSWERED = 5;
/** Alternative route: this many study minutes with ≥1 answer. */
export const MIN_MINUTES = 5;
/** Active days in one Mon–Sun week that earn a freeze. */
export const FREEZE_EARN_ACTIVE_DAYS = 4;
/** Most freezes that can be banked at once. */
export const MAX_FREEZE_BANK = 2;
/** Quiet hours (Africa/Lagos, 24h): no nudges at/after this hour… */
export const QUIET_START_HOUR = 21;
/** …and none before this hour. */
export const QUIET_END_HOUR = 7;

export function isMeaningfulSession(session: StudySession): boolean {
  if (!Number.isFinite(session.answeredCount) || session.answeredCount < 1) return false;
  if (session.answeredCount >= MIN_ANSWERED) return true;
  return (session.minutes ?? 0) >= MIN_MINUTES;
}

const DAY_MS = 86_400_000;

/** Lagos calendar day of `date` as a UTC-midnight timestamp. */
function lagosDayTimestamp(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"));
}

/** "2026-12-12" style Lagos day key. */
export function lagosDayKey(date: Date): string {
  return new Date(lagosDayTimestamp(date)).toISOString().slice(0, 10);
}

/** Hour of day (0–23) in Africa/Lagos. */
export function lagosHour(date: Date): number {
  const hour = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos",
    hour: "2-digit",
    hourCycle: "h23",
  }).format(date);
  return Number(hour) % 24;
}

/** Monday (UTC-midnight timestamp of the Lagos day) of the week containing a day timestamp. */
function mondayOf(dayTs: number): number {
  const dow = new Date(dayTs).getUTCDay(); // 0 Sun … 6 Sat, on the Lagos calendar day
  const sinceMonday = (dow + 6) % 7;
  return dayTs - sinceMonday * DAY_MS;
}

export type StreakStatus = "none" | "active-today" | "at-risk" | "broken";

export interface Streak {
  status: StreakStatus;
  /** Current streak length in days, freeze days included. 0 when none/broken. */
  current: number;
  /** Longest streak ever reached in the supplied history. */
  longest: number;
  /** Freezes banked and available right now. */
  freezeBank: number;
  /** Total freezes earned over the supplied history (banked ones only). */
  freezesEarned: number;
  /** Lagos day keys ("2026-12-12") where a freeze saved the streak. */
  freezeDays: string[];
  /** Distinct active (meaningful-session) days in the history. */
  activeDays: number;
  /** Active days so far in the current Mon–Sun week. */
  activeDaysThisWeek: number;
  /** True once this week's freeze has been earned. */
  freezeEarnedThisWeek: boolean;
  /** Active days still needed this week to earn a freeze (0 when earned/bank full). */
  activeDaysToNextFreeze: number;
  /** Lagos day key of the most recent meaningful session, or null. */
  lastActiveDay: string | null;
}

/**
 * Compute the streak from session history as of `now`.
 *
 * Deterministic day-by-day simulation from the first active day to
 * today, so freeze earning/spending is exactly reproducible from
 * the same history — no stored counters to drift.
 */
export function computeStreak(sessions: StudySession[], now: Date): Streak {
  const todayTs = lagosDayTimestamp(now);
  const active = new Set<number>();
  for (const session of sessions) {
    if (!isMeaningfulSession(session)) continue;
    const dayTs = lagosDayTimestamp(session.at);
    if (dayTs > todayTs) continue; // future-dated rows never count
    active.add(dayTs);
  }

  const empty: Streak = {
    status: "none",
    current: 0,
    longest: 0,
    freezeBank: 0,
    freezesEarned: 0,
    freezeDays: [],
    activeDays: 0,
    activeDaysThisWeek: 0,
    freezeEarnedThisWeek: false,
    activeDaysToNextFreeze: FREEZE_EARN_ACTIVE_DAYS,
    lastActiveDay: null,
  };
  if (active.size === 0) return empty;

  const firstTs = Math.min(...active);
  const thisMonday = mondayOf(todayTs);

  let current = 0;
  let longest = 0;
  let bank = 0;
  let earned = 0;
  const freezeDays: string[] = [];
  let weekMonday = mondayOf(firstTs);
  let weekActive = 0;
  let earnedThisWeek = false;

  for (let dayTs = firstTs; dayTs <= todayTs; dayTs += DAY_MS) {
    const monday = mondayOf(dayTs);
    if (monday !== weekMonday) {
      weekMonday = monday;
      weekActive = 0;
      earnedThisWeek = false;
    }
    if (active.has(dayTs)) {
      current += 1;
      weekActive += 1;
      if (weekActive === FREEZE_EARN_ACTIVE_DAYS && bank < MAX_FREEZE_BANK) {
        bank += 1;
        earned += 1;
        earnedThisWeek = true;
      } else if (weekActive >= FREEZE_EARN_ACTIVE_DAYS) {
        // Earned the right, but the bank was full: the week still
        // counts as "freeze earned" for display; nothing is banked.
        earnedThisWeek = true;
      }
    } else if (dayTs === todayTs) {
      // Today is not over: no break, no freeze spent.
    } else if (current > 0 && bank > 0) {
      bank -= 1;
      current += 1;
      freezeDays.push(new Date(dayTs).toISOString().slice(0, 10));
    } else {
      current = 0;
    }
    if (current > longest) longest = current;
  }

  const lastActiveTs = Math.max(...active);
  const activeToday = active.has(todayTs);
  const status: StreakStatus =
    current === 0 ? "broken" : activeToday ? "active-today" : "at-risk";

  return {
    status,
    current,
    longest,
    freezeBank: bank,
    freezesEarned: earned,
    freezeDays,
    activeDays: active.size,
    activeDaysThisWeek: weekMonday === thisMonday ? weekActive : 0,
    freezeEarnedThisWeek: weekMonday === thisMonday ? earnedThisWeek : false,
    activeDaysToNextFreeze:
      earnedThisWeek || bank >= MAX_FREEZE_BANK
        ? 0
        : Math.max(0, FREEZE_EARN_ACTIVE_DAYS - weekActive),
    lastActiveDay: new Date(lastActiveTs).toISOString().slice(0, 10),
  };
}

export interface NudgeInput {
  streak: Streak;
  /** Weakest topic right now, when known (from progress aggregates). */
  weakestTopic?: { topic: string; subjectName?: string } | null;
  /** Whole days to UTME, when known (see src/lib/countdown.ts). */
  daysToUtme?: number | null;
  now: Date;
  /** When the last nudge was sent, if any — enforces max 1/day. */
  lastNudgeAt?: Date | null;
}

export type NudgeReason =
  | "send"
  | "already-active-today"
  | "already-nudged-today"
  | "quiet-hours";

export interface Nudge {
  shouldSend: boolean;
  reason: NudgeReason;
  /** The exact message text when shouldSend, else null. Nothing is sent here. */
  text: string | null;
}

function dayWord(days: number): string {
  return days === 1 ? "day" : "days";
}

/**
 * Decide the one specific nudge for today, if any. Pure: the caller
 * owns delivery (push/WhatsApp/email) and recording `lastNudgeAt`.
 */
export function buildNudge(input: NudgeInput): Nudge {
  const { streak, now } = input;
  if (streak.status === "active-today") {
    return { shouldSend: false, reason: "already-active-today", text: null };
  }
  if (input.lastNudgeAt && lagosDayKey(input.lastNudgeAt) === lagosDayKey(now)) {
    return { shouldSend: false, reason: "already-nudged-today", text: null };
  }
  const hour = lagosHour(now);
  if (hour >= QUIET_START_HOUR || hour < QUIET_END_HOUR) {
    return { shouldSend: false, reason: "quiet-hours", text: null };
  }

  const topic = input.weakestTopic?.topic?.trim();
  const drill = topic
    ? `${topic} is your weakest topic right now — 10 questions, about 6 minutes`
    : "One short drill — 10 questions, about 6 minutes";
  const countdown =
    input.daysToUtme != null && input.daysToUtme > 0
      ? ` ${input.daysToUtme} ${dayWord(input.daysToUtme)} to UTME.`
      : "";

  let text: string;
  if (streak.status === "at-risk" && streak.current > 0) {
    const freezeNote =
      streak.freezeBank > 0
        ? ` You have ${streak.freezeBank} streak freeze${streak.freezeBank === 1 ? "" : "s"} banked, but a session today saves it for a harder day.`
        : "";
    text = `Your ${streak.current}-day streak ends tonight. ${drill} keeps it alive.${freezeNote}${countdown}`;
  } else if (streak.status === "broken") {
    text = `Start a new streak today. ${drill} is enough — ${FREEZE_EARN_ACTIVE_DAYS} active days this week earns a streak freeze for a hard day.${countdown}`;
  } else {
    text = `Start your streak today. ${drill} is enough — any real session counts, and ${FREEZE_EARN_ACTIVE_DAYS} active days in a week earns a streak freeze.${countdown}`;
  }
  return { shouldSend: true, reason: "send", text };
}
