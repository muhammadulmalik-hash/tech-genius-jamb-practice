import { describe, expect, it } from "vitest";
import { isDue, isReminderHour, parseSubscription, reminderMessage, watHour } from "./push";

describe("push reminders", () => {
  it("uses Nigeria time for sensible hours", () => {
    expect(watHour(new Date("2026-12-12T06:00:00Z"))).toBe(7);
    expect(isReminderHour(new Date("2026-12-12T06:00:00Z"))).toBe(true);
    expect(isReminderHour(new Date("2026-12-12T20:00:00Z"))).toBe(true); // 21:00 WAT
    expect(isReminderHour(new Date("2026-12-12T22:00:00Z"))).toBe(false); // 23:00 WAT
    expect(isReminderHour(new Date("2026-12-12T03:00:00Z"))).toBe(false); // 04:00 WAT
  });
  it("is due every 2 hours, not sooner, never at night", () => {
    const now = new Date("2026-12-12T10:00:00Z");
    expect(isDue(null, now)).toBe(true);
    expect(isDue(new Date("2026-12-12T09:00:00Z"), now)).toBe(false);
    expect(isDue(new Date("2026-12-12T08:00:00Z"), now)).toBe(true);
    expect(isDue(null, new Date("2026-12-12T23:00:00Z"))).toBe(false);
  });
  it("rotates messages and validates subscriptions", () => {
    expect(reminderMessage(new Date()).url).toBe("/practice");
    for (let slot = 0; slot < 14; slot++) {
      const message = reminderMessage(new Date(slot * 2 * 60 * 60 * 1000));
      expect(message.title).toContain("JAMB");
      expect(message.body).toContain("JAMB");
    }
    expect(parseSubscription({ endpoint: "https://x", keys: { p256dh: "a", auth: "b" } })).not.toBeNull();
    expect(parseSubscription({ endpoint: "http://x", keys: { p256dh: "a", auth: "b" } })).toBeNull();
    expect(parseSubscription(null)).toBeNull();
  });
});
