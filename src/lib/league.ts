/**
 * Saturday Mock League — pure scheduling + scoring rules
 * (Phase 3, strategy 2.16). No cash prizes: improvement and
 * raw-score leaderboards, state/centre leagues, champion
 * cards later. One attempt, server-timed, shuffled per
 * student, same paper for everyone.
 *
 * The window: every Saturday, entry opens 07:00 WAT and the
 * last entry starts by 19:00 WAT; each attempt is the real
 * mock length (120 minutes) from its own start, so the last
 * finisher ends 21:00 WAT. Staggered starts inside one
 * window spread the concurrency spike the capacity note
 * warns about (~400 simultaneous mock opens today), and the
 * entry cap keeps a league inside that envelope.
 *
 * The paper: derived deterministically from the leagueId
 * (the Saturday's WAT date) + subject — same batch, same
 * group, same seeded draw for every student with that
 * subject, whatever their own rotation month says. Question
 * and option ORDER is shuffled per student at delivery, so
 * neighbours cannot copy positions. English + the student's
 * 3 subjects, 60+40+40+40 = 180, /400 like the real mock.
 *
 * All date maths is WAT (Africa/Lagos, UTC+1, no DST) done
 * by shifting to a UTC frame — pure and testable.
 */

import { MOCK_DURATION_MIN, type SubjectSlug } from "./jamb";
import { seededShuffle } from "./offlinePack";

export const LEAGUE_ENTRY_OPEN_HOUR_WAT = 7;
export const LEAGUE_LAST_ENTRY_HOUR_WAT = 19;
export const LEAGUE_DURATION_MIN = MOCK_DURATION_MIN;
/** Entries per league — inside today's ~400-open envelope. */
export const LEAGUE_CAPACITY = 300;
/** Submit grace for a slow final save, seconds past deadline. */
export const LEAGUE_SUBMIT_GRACE_SECONDS = 60;

const WAT_OFFSET_MS = 60 * 60 * 1000;

export interface LeagueWindow {
  /** The Saturday's WAT date, YYYY-MM-DD. */
  leagueId: string;
  /** Entry opens (UTC instant). */
  opensAt: Date;
  /** Last entry start (UTC instant). */
  lastEntryAt: Date;
  /** Everything finished by (UTC instant). */
  closesAt: Date;
  phase: "upcoming" | "open" | "closed";
}

function watDateParts(now: Date): { y: number; m: number; d: number; day: number } {
  const wat = new Date(now.getTime() + WAT_OFFSET_MS);
  return { y: wat.getUTCFullYear(), m: wat.getUTCMonth(), d: wat.getUTCDate(), day: wat.getUTCDay() };
}

function windowForSaturday(saturdayWatMidnightUtcMs: number, now: Date): LeagueWindow {
  const opensAt = new Date(saturdayWatMidnightUtcMs + LEAGUE_ENTRY_OPEN_HOUR_WAT * 3600_000 - WAT_OFFSET_MS);
  const lastEntryAt = new Date(saturdayWatMidnightUtcMs + LEAGUE_LAST_ENTRY_HOUR_WAT * 3600_000 - WAT_OFFSET_MS);
  const closesAt = new Date(lastEntryAt.getTime() + LEAGUE_DURATION_MIN * 60_000);
  const leagueId = new Date(saturdayWatMidnightUtcMs).toISOString().slice(0, 10);
  const phase = now < opensAt ? "upcoming" : now <= lastEntryAt ? "open" : "closed";
  return { leagueId, opensAt, lastEntryAt, closesAt, phase };
}

/**
 * The league that matters right now: today's if it is
 * Saturday and entry has not closed, otherwise next
 * Saturday's. (A Saturday evening after last entry points at
 * next week; results for the finished league stay readable
 * by leagueId.)
 */
export function currentOrNextLeague(now = new Date()): LeagueWindow {
  const { y, m, d, day } = watDateParts(now);
  const todayWatMidnight = Date.UTC(y, m, d);
  const daysToSaturday = (6 - day + 7) % 7;
  const thisSaturday = windowForSaturday(todayWatMidnight + daysToSaturday * 86400_000, now);
  if (thisSaturday.phase !== "closed") return thisSaturday;
  return windowForSaturday(todayWatMidnight + (daysToSaturday + 7) * 86400_000, now);
}

/** The window for a named leagueId, or null when malformed / not a Saturday. */
export function leagueWindowById(leagueId: string, now = new Date()): LeagueWindow | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(leagueId)) return null;
  const ms = Date.parse(`${leagueId}T00:00:00Z`);
  if (Number.isNaN(ms) || new Date(ms).getUTCDay() !== 6) return null;
  return windowForSaturday(ms, now);
}

/**
 * Which set + group this Saturday's paper draws from: both
 * rotate by week so consecutive leagues differ, and every
 * student gets the same derivation. Batch cycles the sets
 * that exist; group cycles 1..7.
 */
export function leaguePaperSource(leagueId: string, batchCount: number): { batch: number; group: number } {
  const ms = Date.parse(`${leagueId}T00:00:00Z`);
  const weekIndex = Math.floor(ms / (7 * 86400_000));
  return {
    batch: (weekIndex % batchCount) + 1,
    group: (weekIndex % 7) + 1,
  };
}

/** Deterministic per-league, per-subject draw order seed. */
export function leagueSubjectSeed(leagueId: string, subject: SubjectSlug): string {
  return `league:${leagueId}:${subject}`;
}

/** Per-student delivery shuffle (order + options handled by caller). */
export function leagueDeliveryOrder<T>(items: T[], leagueId: string, userId: string): T[] {
  return seededShuffle(items, `league-delivery:${leagueId}:${userId}`);
}

/** Attempt deadline: start + duration, never past window close. */
export function leagueDeadline(startedAt: Date, window: LeagueWindow): Date {
  const own = new Date(startedAt.getTime() + LEAGUE_DURATION_MIN * 60_000);
  return own < window.closesAt ? own : window.closesAt;
}

export function leagueSubmitAllowed(now: Date, deadline: Date): boolean {
  return now.getTime() <= deadline.getTime() + LEAGUE_SUBMIT_GRACE_SECONDS * 1000;
}

/**
 * Improvement: this score minus the comparison baseline —
 * the student's previous league score when they have one,
 * else their recent mock average, else null (a first-ever
 * score has nothing to improve on and ranks on raw only).
 */
export function leagueImprovement(
  score: number,
  previousLeagueScore: number | null,
  recentMockAverage: number | null,
): number | null {
  const baseline = previousLeagueScore ?? recentMockAverage;
  return baseline === null ? null : score - Math.round(baseline);
}

export const NIGERIAN_STATES = [
  "Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue",
  "Borno", "Cross River", "Delta", "Ebonyi", "Edo", "Ekiti", "Enugu",
  "FCT Abuja", "Gombe", "Imo", "Jigawa", "Kaduna", "Kano", "Katsina",
  "Kebbi", "Kogi", "Kwara", "Lagos", "Nasarawa", "Niger", "Ogun", "Ondo",
  "Osun", "Oyo", "Plateau", "Rivers", "Sokoto", "Taraba", "Yobe", "Zamfara",
] as const;

export type LeagueEntryParse =
  | { ok: true; subjects: SubjectSlug[]; state: string | null; centre: string | null }
  | { ok: false; error: string };

export function parseLeagueEntry(body: unknown, validSubjects: Set<string>): LeagueEntryParse {
  if (!body || typeof body !== "object") return { ok: false, error: "Send your league entry." };
  const b = body as Record<string, unknown>;
  if (!Array.isArray(b.subjects) || b.subjects.length !== 3) {
    return { ok: false, error: "Pick your 3 subjects (Use of English is included)." };
  }
  const subjects = b.subjects as unknown[];
  if (!subjects.every((s) => typeof s === "string" && validSubjects.has(s) && s !== "english")) {
    return { ok: false, error: "Pick 3 valid subjects besides Use of English." };
  }
  if (new Set(subjects).size !== 3) return { ok: false, error: "Pick three different subjects." };
  let state: string | null = null;
  if (b.state !== undefined && b.state !== null && b.state !== "") {
    if (typeof b.state !== "string" || !(NIGERIAN_STATES as readonly string[]).includes(b.state)) {
      return { ok: false, error: "Choose your state from the list." };
    }
    state = b.state;
  }
  let centre: string | null = null;
  if (b.centre !== undefined && b.centre !== null && b.centre !== "") {
    if (typeof b.centre !== "string" || b.centre.trim().length < 2 || b.centre.trim().length > 80) {
      return { ok: false, error: "Centre name should be 2–80 characters." };
    }
    centre = b.centre.trim();
  }
  return { ok: true, subjects: subjects as SubjectSlug[], state, centre };
}

/** Leaderboard display name: first name only, never email. */
export function leagueDisplayName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return first ? first.slice(0, 24) : "Student";
}
