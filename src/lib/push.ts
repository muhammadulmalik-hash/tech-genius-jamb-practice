/** Pure helpers for push notifications. One native permission
 * decision in the installed app controls BOTH kinds: JAMB study
 * reminders (every 2 hours) and chatroom message push. There is
 * no notifications button or custom popup anywhere. */

/** Reminders only inside sensible hours, Nigeria time (WAT = UTC+1). */
export const PUSH_START_HOUR_WAT = 7;
export const PUSH_END_HOUR_WAT = 21;
export const PUSH_INTERVAL_MS = 2 * 60 * 60 * 1000;

export function watHour(date: Date): number {
  return (date.getUTCHours() + 1) % 24;
}

export function isReminderHour(date: Date): boolean {
  const h = watHour(date);
  return h >= PUSH_START_HOUR_WAT && h <= PUSH_END_HOUR_WAT;
}

/** Due when never sent, or the last reminder was at least 2 hours ago. */
export function isDue(lastSentAt: Date | null, now: Date): boolean {
  if (!isReminderHour(now)) return false;
  if (!lastSentAt) return true;
  return now.getTime() - lastSentAt.getTime() >= PUSH_INTERVAL_MS - 5 * 60 * 1000;
}

const MESSAGES = [
  { title: "JAMB practice time 📚", body: "A short JAMB practice now keeps your score climbing." },
  { title: "Your JAMB streak is waiting 🔥", body: "Answer a few JAMB questions and keep today counted." },
  { title: "JAMB weak topic check 🎯", body: "Practise the JAMB topic costing you marks — it takes minutes." },
  { title: "JAMB mock mindset ⏱️", body: "Train under real JAMB timing: 180 questions, 2 hours." },
  { title: "JAMB flashcard flip 🃏", body: "Flip a few JAMB cards for your subjects and lock in answers." },
  { title: "JAMB + WAEC/GCE papers 📝", body: "Practise JAMB questions or a WAEC/GCE past paper by subject and year." },
  { title: "JAMB offline pack ready 📥", body: "Download a JAMB pack and practise even without data." },
];

export function reminderMessage(now: Date) {
  const slot = Math.floor(now.getTime() / PUSH_INTERVAL_MS);
  const m = MESSAGES[slot % MESSAGES.length];
  return { ...m, url: "/practice" };
}

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export function parseSubscription(value: unknown): PushSubscriptionInput | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const keys = v.keys as Record<string, unknown> | undefined;
  if (typeof v.endpoint !== "string" || !v.endpoint.startsWith("https://")) return null;
  if (!keys || typeof keys.p256dh !== "string" || typeof keys.auth !== "string") return null;
  if (v.endpoint.length > 1000 || keys.p256dh.length > 200 || keys.auth.length > 100) return null;
  return { endpoint: v.endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

export function base64UrlToBuffer(s: string): Buffer {
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}
export function bufferToBase64Url(b: Buffer): string {
  return b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Installed-app detection inputs, kept pure for tests. Chrome
 * Android reports "standalone" for a full WebAPK install, but a
 * home-screen install can surface as "minimal-ui" (and some
 * shells as "fullscreen"), so all installed display modes count.
 * Plain browser tabs report "browser" and never prompt. */
export function isStandaloneDisplay(input: {
  displayModeStandalone: boolean;
  displayModeMinimalUi?: boolean;
  displayModeFullscreen?: boolean;
  navigatorStandalone?: boolean;
  androidAppReferrer?: boolean;
}): boolean {
  return input.displayModeStandalone || input.displayModeMinimalUi === true ||
    input.displayModeFullscreen === true || input.navigatorStandalone === true ||
    input.androidAppReferrer === true;
}

export type NotificationPermissionState = "default" | "granted" | "denied";

/**
 * Attempt-flag versioning. The v1 flag was recorded even when
 * Chrome never presented the prompt (a request made on page
 * load, or on pointerdown before transient activation, is
 * silently ignored), leaving phones stuck with no prompt ever.
 * Only the v2 flag counts now, and it is written only once
 * permission is actually decided (granted). A legacy v1 flag
 * is ignored/cleared so stuck phones prompt again after update.
 */
export const NOTIFICATION_PROMPT_ATTEMPT_KEY = "tg-notification-prompt-attempted-v2";
export const LEGACY_NOTIFICATION_PROMPT_ATTEMPT_KEY = "tg-notification-prompt-attempted";

export function promptAttemptRecorded(stored: string | null): boolean {
  return stored === "1";
}

/** Record the attempt only when permission was decided as
 * granted. "default" means the prompt was dismissed or never
 * presented, so the first-tap fallback must stay armed for the
 * next open. "denied" is gated by the permission state itself
 * and must not be recorded, so resetting notifications in
 * Chrome site settings re-arms the prompt. */
export function shouldRecordPromptAttempt(permission: NotificationPermissionState): boolean {
  return permission === "granted";
}

/** Gesture events that carry transient activation in Chrome.
 * pointerdown does NOT reliably count, which is why the old
 * first-tap fallback could fire without ever showing a prompt. */
export const NOTIFICATION_PROMPT_GESTURE_EVENTS = ["click", "touchend", "keydown"] as const;

/**
 * When to trigger the phone's own native permission prompt:
 * only on first open of the INSTALLED app, signed in, with
 * permission not yet decided and no earlier attempt recorded.
 * Plain website browser: never. Granted: subscribe silently
 * (no prompt). Denied: never re-prompt (browser blocks it).
 */
export function shouldRequestNotificationPermission(input: {
  standalone: boolean;
  signedIn: boolean;
  supported: boolean;
  permission: NotificationPermissionState;
  attempted: boolean;
}): boolean {
  return input.standalone && input.signedIn && input.supported &&
    input.permission === "default" && !input.attempted;
}

/** Granted permission (new Allow or earlier) means subscribe
 * this device silently — enabling reminders + chatroom push. */
export function shouldSubscribeSilently(input: {
  standalone: boolean;
  signedIn: boolean;
  supported: boolean;
  permission: NotificationPermissionState;
}): boolean {
  return input.standalone && input.signedIn && input.supported && input.permission === "granted";
}

/** Chat push anti-spam: at most one per device per 5 minutes.
 * Messages inside the window still badge the Chatroom link;
 * the next push after the window carries the latest preview.
 * Announcements bypass this (admin, important, rare). */
export const CHAT_PUSH_THROTTLE_MS = 5 * 60 * 1000;

export interface ChatPushSubscription {
  userId: string;
  lastChatPushAt: Date | null;
}

/** Recipients: opted-in devices of everyone except the sender,
 * throttled per device unless bypassed (announcement). Banned
 * students can read, so their devices may receive pushes. */
export function selectChatPushRecipients<T extends ChatPushSubscription>(
  subs: T[],
  senderId: string,
  now: Date,
  bypassThrottle = false,
): T[] {
  return subs.filter((sub) =>
    sub.userId !== senderId &&
    (bypassThrottle || !sub.lastChatPushAt ||
      now.getTime() - sub.lastChatPushAt.getTime() >= CHAT_PUSH_THROTTLE_MS));
}

function excerpt(text: string, max = 80): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

/** Chatroom message push: sender display name + short preview
 * only — never emails. Tap opens the chatroom. */
export function chatPushPreview(input: {
  senderName: string;
  body: string;
  hasImage: boolean;
  hasFile?: boolean;
  hasVoice?: boolean;
  /** Private room: title carries the room, tap opens it. */
  roomName?: string;
  url?: string;
}): { title: string; body: string; url: string; tag: string } {
  const caption = excerpt(input.body);
  const body = input.hasVoice
    ? `${input.senderName} sent a voice note${caption ? `: ${caption}` : ""}`
    : input.hasImage
    ? `${input.senderName} sent an image${caption ? `: ${caption}` : ""}`
    : input.hasFile
      ? `${input.senderName} sent a file${caption ? `: ${caption}` : ""}`
      : `${input.senderName}: ${caption}`;
  return {
    title: input.roomName ? excerpt(input.roomName, 60) : "Tech Genius Chatroom",
    body: excerpt(body, 120),
    url: input.url ?? "/chatroom",
    tag: "tg-chatroom",
  };
}

/** Admin announcement push (always sent, bypasses throttle). */
export function announcementPushPreview(body: string): {
  title: string; body: string; url: string; tag: string;
} {
  return {
    title: "Tech Genius Chatroom announcement",
    body: excerpt(body, 120),
    url: "/chatroom",
    tag: "tg-chatroom",
  };
}
