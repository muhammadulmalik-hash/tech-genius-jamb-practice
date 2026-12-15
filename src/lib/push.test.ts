import { describe, expect, it } from "vitest";
import { announcementPushPreview, chatPushPreview, isDue, isReminderHour, isStandaloneDisplay, LEGACY_NOTIFICATION_PROMPT_ATTEMPT_KEYS, NOTIFICATION_PROMPT_COOLDOWN_MS, NOTIFICATION_PROMPT_GESTURE_EVENTS, parseSubscription, promptRequestCooledDown, reminderMessage, selectChatPushRecipients, shouldRequestNotificationPermission, shouldSubscribeSilently, watHour } from "./push";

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

describe("native-prompt-only opt-in (no button, no custom popup)", () => {
  const base = { standalone: true, signedIn: true, supported: true };
  it("prompts in installed app, signed in, undecided — no attempt flag gate", () => {
    expect(shouldRequestNotificationPermission({ ...base, permission: "default" })).toBe(true);
    // Plain website browser: never prompt.
    expect(shouldRequestNotificationPermission({ ...base, standalone: false, permission: "default" })).toBe(false);
    // Signed out / unsupported: no prompt.
    expect(shouldRequestNotificationPermission({ ...base, signedIn: false, permission: "default" })).toBe(false);
    expect(shouldRequestNotificationPermission({ ...base, supported: false, permission: "default" })).toBe(false);
    // Denied: Chrome blocks re-prompt until settings reset.
    // Granted: no prompt needed, subscribes silently.
    expect(shouldRequestNotificationPermission({ ...base, permission: "denied" })).toBe(false);
    expect(shouldRequestNotificationPermission({ ...base, permission: "granted" })).toBe(false);
  });
  it("one Allow subscribes silently, enabling reminders + chatroom together", () => {
    expect(shouldSubscribeSilently({ ...base, permission: "granted" })).toBe(true);
    expect(shouldSubscribeSilently({ ...base, standalone: false, permission: "granted" })).toBe(false);
    expect(shouldSubscribeSilently({ ...base, permission: "denied" })).toBe(false);
    expect(shouldSubscribeSilently({ ...base, permission: "default" })).toBe(false);
  });
  it("detects installed app display modes", () => {
    expect(isStandaloneDisplay({ displayModeStandalone: true })).toBe(true);
    expect(isStandaloneDisplay({ displayModeStandalone: false, navigatorStandalone: true })).toBe(true);
    // Chrome home-screen installs can surface as minimal-ui.
    expect(isStandaloneDisplay({ displayModeStandalone: false, displayModeMinimalUi: true })).toBe(true);
    expect(isStandaloneDisplay({ displayModeStandalone: false, displayModeFullscreen: true })).toBe(true);
    expect(isStandaloneDisplay({ displayModeStandalone: false, androidAppReferrer: true })).toBe(true);
    expect(isStandaloneDisplay({ displayModeStandalone: false })).toBe(false);
  });
  it("legacy attempt flags are cleared, never consulted", () => {
    // Both the v1 flag (set without a prompt ever showing) and
    // the v2 flag (set on grant, then blocking a later revoke)
    // are retired: permission state alone gates the prompt, so
    // a stuck phone prompts again on its next tap.
    expect(LEGACY_NOTIFICATION_PROMPT_ATTEMPT_KEYS).toContain("tg-notification-prompt-attempted");
    expect(LEGACY_NOTIFICATION_PROMPT_ATTEMPT_KEYS).toContain("tg-notification-prompt-attempted-v2");
    expect(shouldRequestNotificationPermission({ ...base, permission: "default" })).toBe(true);
  });
  it("every tap retries until decided, touchend+click folded by cooldown", () => {
    expect(promptRequestCooledDown(null, 10_000)).toBe(true);
    expect(promptRequestCooledDown(10_000, 10_000 + NOTIFICATION_PROMPT_COOLDOWN_MS - 1)).toBe(false);
    expect(promptRequestCooledDown(10_000, 10_000 + NOTIFICATION_PROMPT_COOLDOWN_MS)).toBe(true);
  });
  it("gesture fallback uses activation events, not pointerdown", () => {
    expect(NOTIFICATION_PROMPT_GESTURE_EVENTS).toContain("click");
    expect(NOTIFICATION_PROMPT_GESTURE_EVENTS).toContain("touchend");
    expect(NOTIFICATION_PROMPT_GESTURE_EVENTS).not.toContain("pointerdown");
  });
});

describe("chatroom push", () => {
  const now = new Date("2026-12-14T19:45:00.000Z");
  const sub = (userId: string, minutesAgo: number | null) => ({
    userId,
    lastChatPushAt: minutesAgo === null ? null : new Date(now.getTime() - minutesAgo * 60_000),
  });

  it("excludes the sender and throttles to one push per device per 5 minutes", () => {
    const subs = [sub("sender", null), sub("ada", null), sub("bola", 2), sub("chi", 6), sub("ada", 1)];
    const picked = selectChatPushRecipients(subs, "sender", now);
    expect(picked.map((s) => s.userId)).toEqual(["ada", "chi"]);
    // Announcement bypasses the throttle but still excludes sender.
    expect(selectChatPushRecipients(subs, "sender", now, true).map((s) => s.userId))
      .toEqual(["ada", "bola", "chi", "ada"]);
  });

  it("formats text, image and announcement previews without emails", () => {
    expect(chatPushPreview({ senderName: "Ada", body: "Who is revising Physics?", hasImage: false }))
      .toEqual({ title: "Tech Genius Chatroom", body: "Ada: Who is revising Physics?", url: "/chatroom", tag: "tg-chatroom" });
    expect(chatPushPreview({ senderName: "Ada", body: "", hasImage: false, hasVoice: true }).body)
      .toBe("Ada sent a voice note");
    expect(chatPushPreview({ senderName: "Ada", body: "", hasImage: true }).body)
      .toBe("Ada sent an image");
    expect(chatPushPreview({ senderName: "Ada", body: "see this diagram", hasImage: true }).body)
      .toBe("Ada sent an image: see this diagram");
    const long = chatPushPreview({ senderName: "Ada", body: "x".repeat(300), hasImage: false });
    expect(long.body.length).toBeLessThanOrEqual(121);
    expect(announcementPushPreview("Mock league Saturday 10am"))
      .toEqual({ title: "Tech Genius Chatroom announcement", body: "Mock league Saturday 10am", url: "/chatroom", tag: "tg-chatroom" });
  });
});
