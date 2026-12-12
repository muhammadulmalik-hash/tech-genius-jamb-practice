/**
 * UTME countdown + honest pace strip (Phase 1, competitor strategy §2.8).
 *
 * Dates (owner-supplied 2026-12-12): UTME window 15–25 March 2027,
 * JAMB mock 20 February 2027. The countdown targets the START of the
 * window (15 March) and labels it as such — a student's own sitting
 * may fall later in the window, so counting to the start is the safe,
 * honest number. No WAEC date is shown: no firm WAEC date is known
 * here, and inventing one would mislead students.
 *
 * The pace message is a function of days left only. It claims nothing
 * about the student's mastery or syllabus coverage — we do not show
 * numbers we have not measured.
 */

export const UTME_START_ISO = "2027-03-15";
export const UTME_END_ISO = "2027-03-25";
export const JAMB_MOCK_ISO = "2027-02-20";

export const UTME_START_LABEL = "15 March 2027";
export const UTME_WINDOW_LABEL = "15–25 March 2027";
export const JAMB_MOCK_LABEL = "20 February 2027";

export type CountdownPhase = "before-mock" | "mock-to-utme" | "utme-window" | "after-utme";

export interface Countdown {
  phase: CountdownPhase;
  /** Whole calendar days (Africa/Lagos) until 15 Mar 2027; 0 on the day, negative after. */
  daysToUtme: number;
  /** Whole calendar days until the 20 Feb 2027 mock; negative after it. */
  daysToMock: number;
  /** Whole weeks left before UTME starts (floor), never negative. */
  weeksToUtme: number;
  headline: string;
  /** One honest pace sentence for the plan strip. */
  planMessage: string;
  /** Suggested daily study minutes for this band, or null in/after the window. */
  suggestedDailyMinutes: number | null;
  /** WhatsApp-status-ready share text. No prices, no score claims. */
  shareText: string;
}

/** Calendar date (y/m/d) of `now` in Africa/Lagos, as a UTC-midnight timestamp. */
function lagosDayTimestamp(now: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"));
}

function isoDayTimestamp(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Whole calendar days from today (Lagos) to an ISO date; negative once past. */
export function daysUntil(isoDate: string, now: Date): number {
  return Math.round((isoDayTimestamp(isoDate) - lagosDayTimestamp(now)) / 86_400_000);
}

function dayWord(days: number): string {
  return days === 1 ? "day" : "days";
}

function paceFor(daysToUtme: number): { planMessage: string; suggestedDailyMinutes: number | null } {
  if (daysToUtme > 90) {
    return {
      suggestedDailyMinutes: 25,
      planMessage:
        "Plenty of runway. A steady 25 minutes a day now — one subject drill or a short practice set — beats cramming later.",
    };
  }
  if (daysToUtme > 60) {
    return {
      suggestedDailyMinutes: 40,
      planMessage:
        "Build the habit: about 40 minutes a day, rotating your four subjects, with a full mock at the weekend.",
    };
  }
  if (daysToUtme > 30) {
    return {
      suggestedDailyMinutes: 60,
      planMessage:
        "Time to tighten up: about an hour a day, and a timed mock each week so the real format feels familiar.",
    };
  }
  if (daysToUtme > 14) {
    return {
      suggestedDailyMinutes: 90,
      planMessage:
        "Final stretch: about 90 focused minutes a day — timed mocks, then review every question you got wrong.",
    };
  }
  if (daysToUtme >= 1) {
    return {
      suggestedDailyMinutes: 90,
      planMessage:
        "Exam is close. Keep it to timed mocks and reviewing your mistakes — sleep well, and don't start brand-new topics now.",
    };
  }
  return { suggestedDailyMinutes: null, planMessage: "" };
}

export function getCountdown(now: Date = new Date()): Countdown {
  const daysToUtme = daysUntil(UTME_START_ISO, now);
  const daysToMock = daysUntil(JAMB_MOCK_ISO, now);
  const daysToUtmeEnd = daysUntil(UTME_END_ISO, now);
  const weeksToUtme = Math.max(0, Math.floor(daysToUtme / 7));

  const phase: CountdownPhase =
    daysToUtmeEnd < 0
      ? "after-utme"
      : daysToUtme <= 0
        ? "utme-window"
        : daysToMock > 0
          ? "before-mock"
          : "mock-to-utme";

  let headline: string;
  let planMessage: string;
  let suggestedDailyMinutes: number | null;

  if (phase === "after-utme") {
    headline = "UTME 2027 window has ended";
    planMessage =
      "The 15–25 March 2027 UTME window is over. WAEC/GCE practice is still here when you need it.";
    suggestedDailyMinutes = null;
  } else if (phase === "utme-window") {
    headline = "UTME 2027 is on now";
    planMessage = `The exam window runs ${UTME_WINDOW_LABEL}. Check your slip for your own date and centre, arrive early, and rest between now and your sitting.`;
    suggestedDailyMinutes = null;
  } else {
    headline = `${daysToUtme} ${dayWord(daysToUtme)} to UTME`;
    ({ planMessage, suggestedDailyMinutes } = paceFor(daysToUtme));
  }

  const shareText =
    phase === "before-mock" || phase === "mock-to-utme"
      ? `${daysToUtme} ${dayWord(daysToUtme)} to UTME 2027 (starts ${UTME_START_LABEL}). ` +
        `I'm preparing with Tech Genius JAMB Practice — real past questions for JAMB + WAEC. ` +
        `techgeniusjambpractice.com`
      : phase === "utme-window"
        ? `UTME 2027 is on (${UTME_WINDOW_LABEL}). I prepared with Tech Genius JAMB Practice. techgeniusjambpractice.com`
        : `UTME 2027 done. WAEC/GCE practice continues on Tech Genius JAMB Practice. techgeniusjambpractice.com`;

  return {
    phase,
    daysToUtme,
    daysToMock,
    weeksToUtme,
    headline,
    planMessage,
    suggestedDailyMinutes,
    shareText,
  };
}

/** wa.me share link carrying the countdown text (opens WhatsApp's share picker). */
export function whatsappShareUrl(shareText: string): string {
  return `https://wa.me/?text=${encodeURIComponent(shareText)}`;
}
