import { describe, expect, it } from "vitest";
import {
  buildNudge,
  computeStreak,
  isMeaningfulSession,
  lagosDayKey,
  type StudySession,
} from "./streak";

// 2026-12-07 is a Monday; 12 Dec 2026 is a Saturday (Lagos).
// Midday UTC = 13:00 Lagos, safely inside the same calendar day.
const at = (isoDay: string, hourUtc = 12) =>
  new Date(`${isoDay}T${String(hourUtc).padStart(2, "0")}:00:00Z`);
const session = (isoDay: string, answeredCount = 10, kind: StudySession["kind"] = "drill") => ({
  kind,
  answeredCount,
  at: at(isoDay),
});

describe("isMeaningfulSession", () => {
  it("counts any real session kind at 5+ answers", () => {
    for (const kind of ["drill", "cards", "mock", "waec", "practice"] as const) {
      expect(isMeaningfulSession({ kind, answeredCount: 5, at: at("2026-12-12") })).toBe(true);
    }
  });

  it("does not count opening the app: few answers, no time", () => {
    expect(isMeaningfulSession(session("2026-12-12", 0))).toBe(false);
    expect(isMeaningfulSession(session("2026-12-12", 4))).toBe(false);
    expect(
      isMeaningfulSession({ kind: "cards", answeredCount: 0, minutes: 30, at: at("2026-12-12") }),
    ).toBe(false);
  });

  it("counts a slow careful session: 5+ minutes with at least one answer", () => {
    expect(
      isMeaningfulSession({ kind: "drill", answeredCount: 2, minutes: 6, at: at("2026-12-12") }),
    ).toBe(true);
  });
});

describe("computeStreak", () => {
  it("no sessions: status none, freeze progress at zero", () => {
    const s = computeStreak([], at("2026-12-12"));
    expect(s.status).toBe("none");
    expect(s.current).toBe(0);
    expect(s.activeDaysToNextFreeze).toBe(4);
  });

  it("active today, and same-day sessions count once", () => {
    const s = computeStreak(
      [session("2026-12-11"), session("2026-12-12"), session("2026-12-12", 20, "mock")],
      at("2026-12-12"),
    );
    expect(s.status).toBe("active-today");
    expect(s.current).toBe(2);
    expect(s.activeDays).toBe(2);
  });

  it("today not over: yesterday-only streak is at-risk, not broken, no freeze spent", () => {
    const s = computeStreak(
      [session("2026-12-07"), session("2026-12-08"), session("2026-12-09"), session("2026-12-10"), session("2026-12-11")],
      at("2026-12-12"),
    );
    expect(s.status).toBe("at-risk");
    expect(s.current).toBe(5);
    expect(s.freezeBank).toBe(1); // earned Thu (4th active day), unspent
    expect(s.freezeDays).toEqual([]);
  });

  it("earns a freeze on the 4th active day of the week and spends it on a missed day", () => {
    // Mon–Thu active (freeze earned Thu), Fri missed (freeze), Sat active.
    const s = computeStreak(
      [session("2026-12-07"), session("2026-12-08"), session("2026-12-09"), session("2026-12-10"), session("2026-12-12")],
      at("2026-12-12"),
    );
    expect(s.status).toBe("active-today");
    expect(s.current).toBe(6); // freeze day counts toward the streak
    expect(s.freezeDays).toEqual(["2026-12-11"]);
    expect(s.freezesEarned).toBe(1);
    expect(s.freezeBank).toBe(0);
    expect(s.freezeEarnedThisWeek).toBe(true);
  });

  it("one freeze cannot save two missed days", () => {
    // Mon–Thu active, Fri+Sat missed, Sun active again.
    const s = computeStreak(
      [session("2026-12-07"), session("2026-12-08"), session("2026-12-09"), session("2026-12-10"), session("2026-12-13")],
      at("2026-12-13"),
    );
    expect(s.freezeDays).toEqual(["2026-12-11"]);
    expect(s.longest).toBe(5);
    expect(s.current).toBe(1);
    expect(s.status).toBe("active-today");
  });

  it("a missed day with no freeze breaks the streak", () => {
    const s = computeStreak([session("2026-12-10"), session("2026-12-12")], at("2026-12-12"));
    expect(s.current).toBe(1);
    expect(s.longest).toBe(1);
    expect(s.freezeBank).toBe(0);
  });

  it("broken status when the last active day is long past", () => {
    const s = computeStreak([session("2026-12-07")], at("2026-12-12"));
    expect(s.status).toBe("broken");
    expect(s.current).toBe(0);
    expect(s.longest).toBe(1);
    expect(s.lastActiveDay).toBe("2026-12-07");
  });

  it("freeze bank caps at 2 across weeks", () => {
    const days = [
      "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", // week 1: earn
      "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", // week 2: earn (missed Fri–Sun spend freezes!)
    ];
    // Fri 11 + Sat 12 spend both freezes... bank never reaches 2 here;
    // use unbroken weeks instead:
    const unbroken: StudySession[] = [];
    for (let d = 7; d <= 27; d++) {
      unbroken.push(session(`2026-12-${String(d).padStart(2, "0")}`));
    }
    void days;
    const s = computeStreak(unbroken, at("2026-12-27"));
    expect(s.current).toBe(21);
    expect(s.freezeBank).toBe(2); // capped, third week's freeze not banked
    expect(s.freezesEarned).toBe(2);
  });

  it("freeze days do not count as active days toward the next freeze", () => {
    // Week 1 Mon–Thu earn; Fri freeze; Sat+Sun active.
    // Week 2: only Mon active so far — progress is 1, not padded by the freeze.
    const s = computeStreak(
      [
        session("2026-12-07"), session("2026-12-08"), session("2026-12-09"), session("2026-12-10"),
        session("2026-12-12"), session("2026-12-13"), session("2026-12-14"),
      ],
      at("2026-12-14"),
    );
    expect(s.freezeDays).toEqual(["2026-12-11"]);
    expect(s.activeDaysThisWeek).toBe(1);
    expect(s.activeDaysToNextFreeze).toBe(3);
  });

  it("ignores non-meaningful and future-dated sessions", () => {
    const s = computeStreak(
      [session("2026-12-12", 2), session("2026-12-20", 50)],
      at("2026-12-12"),
    );
    expect(s.status).toBe("none");
  });

  it("uses the Lagos calendar day near midnight", () => {
    // 23:30 UTC on 11 Dec is already 00:30 on 12 Dec in Lagos.
    expect(lagosDayKey(new Date("2026-12-11T23:30:00Z"))).toBe("2026-12-12");
    const s = computeStreak(
      [{ kind: "drill", answeredCount: 10, at: new Date("2026-12-11T23:30:00Z") }],
      at("2026-12-12"),
    );
    expect(s.status).toBe("active-today");
  });
});

describe("buildNudge (pure — sends nothing)", () => {
  const atRisk = computeStreak(
    [session("2026-12-07"), session("2026-12-08"), session("2026-12-09"), session("2026-12-10"), session("2026-12-11")],
    at("2026-12-12"),
  );

  it("specific at-risk nudge: streak, weakest topic, minutes, freeze, countdown", () => {
    const nudge = buildNudge({
      streak: atRisk,
      weakestTopic: { topic: "Ecology", subjectName: "Biology" },
      daysToUtme: 93,
      now: at("2026-12-12", 15), // 16:00 Lagos
    });
    expect(nudge.shouldSend).toBe(true);
    expect(nudge.text).toContain("5-day streak ends tonight");
    expect(nudge.text).toContain("Ecology is your weakest topic");
    expect(nudge.text).toContain("10 questions, about 6 minutes");
    expect(nudge.text).toContain("1 streak freeze banked");
    expect(nudge.text).toContain("93 days to UTME");
  });

  it("no nudge when already active today", () => {
    const streak = computeStreak([session("2026-12-12")], at("2026-12-12"));
    const nudge = buildNudge({ streak, now: at("2026-12-12", 15) });
    expect(nudge).toEqual({ shouldSend: false, reason: "already-active-today", text: null });
  });

  it("max one nudge per Lagos day", () => {
    const nudge = buildNudge({
      streak: atRisk,
      now: at("2026-12-12", 15),
      lastNudgeAt: at("2026-12-12", 8),
    });
    expect(nudge.reason).toBe("already-nudged-today");
    const yesterday = buildNudge({
      streak: atRisk,
      now: at("2026-12-12", 15),
      lastNudgeAt: at("2026-12-11", 15),
    });
    expect(yesterday.shouldSend).toBe(true);
  });

  it("quiet hours 21:00–07:00 Lagos", () => {
    // 21:30 Lagos = 20:30 UTC; 06:30 Lagos = 05:30 UTC; 07:00 Lagos = 06:00 UTC.
    expect(buildNudge({ streak: atRisk, now: new Date("2026-12-12T20:30:00Z") }).reason).toBe(
      "quiet-hours",
    );
    expect(buildNudge({ streak: atRisk, now: new Date("2026-12-12T05:30:00Z") }).reason).toBe(
      "quiet-hours",
    );
    expect(buildNudge({ streak: atRisk, now: new Date("2026-12-12T06:00:00Z") }).shouldSend).toBe(
      true,
    );
  });

  it("broken and new streaks get a restart nudge naming the freeze rule", () => {
    const broken = computeStreak([session("2026-12-07")], at("2026-12-12"));
    const nudge = buildNudge({ streak: broken, now: at("2026-12-12", 15) });
    expect(nudge.text).toContain("Start a new streak today");
    expect(nudge.text).toContain("earns a streak freeze");

    const none = computeStreak([], at("2026-12-12"));
    expect(buildNudge({ streak: none, now: at("2026-12-12", 15) }).text).toContain(
      "Start your streak today",
    );
  });
});
