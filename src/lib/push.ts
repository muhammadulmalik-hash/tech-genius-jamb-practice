/** Pure helpers for push study reminders (opt-in, every 2 hours). */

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
