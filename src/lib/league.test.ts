import { describe, expect, it } from "vitest";
import {
  currentOrNextLeague,
  leagueDeadline,
  leagueDisplayName,
  leagueImprovement,
  leaguePaperSource,
  leagueSubmitAllowed,
  leagueWindowById,
  parseLeagueEntry,
} from "./league";

// 2026-12-12 is a Saturday. WAT = UTC+1.
describe("Saturday league scheduling (WAT)", () => {
  it("Saturday morning WAT: today's league, entry open 07:00–19:00 WAT", () => {
    const w = currentOrNextLeague(new Date("2026-12-12T11:00:00Z")); // 12:00 WAT
    expect(w.leagueId).toBe("2026-12-12");
    expect(w.phase).toBe("open");
    expect(w.opensAt.toISOString()).toBe("2026-12-12T06:00:00.000Z");
    expect(w.lastEntryAt.toISOString()).toBe("2026-12-12T18:00:00.000Z");
    expect(w.closesAt.toISOString()).toBe("2026-12-12T20:00:00.000Z");
  });

  it("Saturday before 07:00 WAT is upcoming, same day", () => {
    const w = currentOrNextLeague(new Date("2026-12-12T05:00:00Z")); // 06:00 WAT
    expect(w.leagueId).toBe("2026-12-12");
    expect(w.phase).toBe("upcoming");
  });

  it("Saturday after last entry points at next Saturday", () => {
    const w = currentOrNextLeague(new Date("2026-12-12T19:00:00Z")); // 20:00 WAT
    expect(w.leagueId).toBe("2026-12-19");
    expect(w.phase).toBe("upcoming");
  });

  it("midweek points at the coming Saturday", () => {
    const w = currentOrNextLeague(new Date("2026-12-09T11:00:00Z")); // Wednesday
    expect(w.leagueId).toBe("2026-12-12");
    expect(w.phase).toBe("upcoming");
  });

  it("leagueWindowById rejects non-Saturdays and junk", () => {
    expect(leagueWindowById("2026-12-12")).not.toBeNull();
    expect(leagueWindowById("2026-12-13")).toBeNull(); // Sunday
    expect(leagueWindowById("nope")).toBeNull();
  });

  it("deadline is start + 120 minutes, capped at window close", () => {
    const w = currentOrNextLeague(new Date("2026-12-12T11:00:00Z"));
    expect(leagueDeadline(new Date("2026-12-12T11:00:00Z"), w).toISOString()).toBe(
      "2026-12-12T13:00:00.000Z",
    );
    expect(leagueDeadline(new Date("2026-12-12T18:00:00Z"), w).toISOString()).toBe(
      "2026-12-12T20:00:00.000Z",
    );
  });

  it("submit grace is 60 seconds past deadline, no more", () => {
    const deadline = new Date("2026-12-12T13:00:00Z");
    expect(leagueSubmitAllowed(new Date("2026-12-12T13:00:59Z"), deadline)).toBe(true);
    expect(leagueSubmitAllowed(new Date("2026-12-12T13:01:01Z"), deadline)).toBe(false);
  });
});

describe("league paper source and improvement", () => {
  it("batch and group rotate deterministically by week", () => {
    const a = leaguePaperSource("2026-12-12", 2);
    expect(leaguePaperSource("2026-12-12", 2)).toEqual(a);
    const b = leaguePaperSource("2026-12-19", 2);
    expect(b.group).not.toBe(a.group);
    expect(a.batch).toBeGreaterThanOrEqual(1);
    expect(a.batch).toBeLessThanOrEqual(2);
    expect(a.group).toBeGreaterThanOrEqual(1);
    expect(a.group).toBeLessThanOrEqual(7);
  });

  it("improvement prefers previous league, then mock average, else null", () => {
    expect(leagueImprovement(230, 180, 200)).toBe(50);
    expect(leagueImprovement(230, null, 200.4)).toBe(30);
    expect(leagueImprovement(230, null, null)).toBeNull();
    expect(leagueImprovement(170, 180, null)).toBe(-10);
  });
});

describe("league entry parsing", () => {
  const valid = new Set(["english", "biology", "chemistry", "physics"]);
  it("accepts 3 subjects with state and centre", () => {
    const parsed = parseLeagueEntry(
      { subjects: ["biology", "chemistry", "physics"], state: "Lagos", centre: "Elite Pen" },
      valid,
    );
    expect(parsed).toEqual({
      ok: true,
      subjects: ["biology", "chemistry", "physics"],
      state: "Lagos",
      centre: "Elite Pen",
    });
  });
  it("rejects English, duplicates, wrong counts and bad states", () => {
    expect(parseLeagueEntry({ subjects: ["english", "biology", "chemistry"] }, valid).ok).toBe(false);
    expect(parseLeagueEntry({ subjects: ["biology", "biology", "chemistry"] }, valid).ok).toBe(false);
    expect(parseLeagueEntry({ subjects: ["biology", "chemistry"] }, valid).ok).toBe(false);
    expect(
      parseLeagueEntry({ subjects: ["biology", "chemistry", "physics"], state: "Atlantis" }, valid).ok,
    ).toBe(false);
  });
  it("display name is first name only", () => {
    expect(leagueDisplayName("Mufeedat Adebayo")).toBe("Mufeedat");
    expect(leagueDisplayName("")).toBe("Student");
  });
});
