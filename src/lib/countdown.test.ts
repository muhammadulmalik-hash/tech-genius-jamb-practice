import { describe, expect, it } from "vitest";
import {
  daysUntil,
  getCountdown,
  whatsappShareUrl,
  JAMB_MOCK_ISO,
  UTME_START_ISO,
} from "./countdown";

// Midday UTC = 13:00 Lagos, safely inside the same calendar day.
const at = (isoDay: string) => new Date(`${isoDay}T12:00:00Z`);

describe("daysUntil (Africa/Lagos calendar days)", () => {
  it("counts whole days to UTME start from 12 Dec 2026", () => {
    expect(daysUntil(UTME_START_ISO, at("2026-12-12"))).toBe(93);
  });

  it("is 0 on the day itself and negative after", () => {
    expect(daysUntil(UTME_START_ISO, at("2027-03-15"))).toBe(0);
    expect(daysUntil(UTME_START_ISO, at("2027-03-16"))).toBe(-1);
  });

  it("uses the Lagos date, not UTC, near midnight", () => {
    // 23:30 UTC on 14 Mar is already 00:30 on 15 Mar in Lagos.
    expect(daysUntil(UTME_START_ISO, new Date("2027-03-14T23:30:00Z"))).toBe(0);
    // 22:30 UTC is 23:30 Lagos — still 14 Mar there.
    expect(daysUntil(UTME_START_ISO, new Date("2027-03-14T22:30:00Z"))).toBe(1);
  });

  it("counts to the mock date", () => {
    expect(daysUntil(JAMB_MOCK_ISO, at("2026-12-12"))).toBe(70);
    expect(daysUntil(JAMB_MOCK_ISO, at("2027-02-20"))).toBe(0);
  });
});

describe("getCountdown phases", () => {
  it("before the mock: both counts shown", () => {
    const c = getCountdown(at("2026-12-12"));
    expect(c.phase).toBe("before-mock");
    expect(c.daysToUtme).toBe(93);
    expect(c.daysToMock).toBe(70);
    expect(c.weeksToUtme).toBe(13);
    expect(c.headline).toBe("93 days to UTME");
  });

  it("on mock day it flips to mock-to-utme", () => {
    const c = getCountdown(at("2027-02-20"));
    expect(c.phase).toBe("mock-to-utme");
    expect(c.daysToMock).toBe(0);
    expect(c.daysToUtme).toBe(23);
  });

  it("singular day wording the day before UTME", () => {
    const c = getCountdown(at("2027-03-14"));
    expect(c.headline).toBe("1 day to UTME");
    expect(c.shareText).toContain("1 day to UTME 2027");
  });

  it("inside the window (15–25 Mar) says the exam is on", () => {
    for (const day of ["2027-03-15", "2027-03-20", "2027-03-25"]) {
      const c = getCountdown(at(day));
      expect(c.phase).toBe("utme-window");
      expect(c.headline).toBe("UTME 2027 is on now");
      expect(c.suggestedDailyMinutes).toBeNull();
      expect(c.planMessage).toContain("15–25 March 2027");
    }
  });

  it("after the window it stops counting down", () => {
    const c = getCountdown(at("2027-03-26"));
    expect(c.phase).toBe("after-utme");
    expect(c.headline).toContain("ended");
    expect(c.suggestedDailyMinutes).toBeNull();
  });
});

describe("pace strip — honest, days-left only", () => {
  it("scales suggested minutes as the exam nears", () => {
    expect(getCountdown(at("2026-12-12")).suggestedDailyMinutes).toBe(25); // 93d
    expect(getCountdown(at("2027-01-01")).suggestedDailyMinutes).toBe(40); // 73d
    expect(getCountdown(at("2027-02-01")).suggestedDailyMinutes).toBe(60); // 42d
    expect(getCountdown(at("2027-02-20")).suggestedDailyMinutes).toBe(90); // 23d
    expect(getCountdown(at("2027-03-10")).suggestedDailyMinutes).toBe(90); // 5d
  });

  it("never claims mastery, coverage or a projected score", () => {
    for (const day of ["2026-12-12", "2027-01-15", "2027-02-20", "2027-03-10"]) {
      const c = getCountdown(at(day));
      expect(c.planMessage).not.toMatch(/%|mastery|coverage|projected|score of/i);
      expect(c.planMessage.length).toBeGreaterThan(20);
    }
  });

  it("never invents a WAEC date", () => {
    for (const day of ["2026-12-12", "2027-03-20", "2027-04-01"]) {
      const c = getCountdown(at(day));
      expect(c.planMessage).not.toMatch(/WAEC[^.]*\d{1,2} (January|February|March|April|May|June)/);
      expect(c.shareText).not.toMatch(/days to WAEC/i);
    }
  });
});

describe("share text", () => {
  it("names the start date clearly and carries no price", () => {
    const c = getCountdown(at("2026-12-12"));
    expect(c.shareText).toContain("93 days to UTME 2027 (starts 15 March 2027)");
    expect(c.shareText).toContain("techgeniusjambpractice.com");
    expect(c.shareText).not.toMatch(/₦|free|subscribe/i);
  });

  it("builds an encoded wa.me link", () => {
    const url = whatsappShareUrl("93 days & counting");
    expect(url).toBe("https://wa.me/?text=93%20days%20%26%20counting");
  });
});
