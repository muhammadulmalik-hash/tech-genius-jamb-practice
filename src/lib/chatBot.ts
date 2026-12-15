/**
 * Tech Genius Bot: clearly-labelled chatroom welcome bot.
 * Its ONLY function (user decision 2026-12-15) is welcoming
 * a member who drops their first-ever chatroom message, once
 * per user ever. No discussion prompts, no sessions, no
 * tagged/mention replies, no FAQ answers. Admin control is a
 * plain On/Off switch (default On). Every bot message carries the BOT
 * label; the bot is never a fake student.
 */
export const BOT_NAME = "Tech Genius Bot";
export const BOT_USER_ID = "tech-genius-bot";
export const BOT_EMAIL = "bot@techgeniusjambpractice.com";
/** Singleton settings row id in ChatBotSession (kept table). */
export const BOT_SESSION_ID = "chatroom";
/** Short natural delay before a welcome posts. */
export const BOT_WELCOME_DELAY_MS = 4_000;
/** Bot posts at most one welcome every 10 seconds. */
export const BOT_MIN_GAP_MS = 10_000;

/** First-message welcome, once per student ever. */
export function botWelcome(name: string): string {
  const first = name.replace(/\s+/g, " ").trim().split(" ")[0]?.slice(0, 40) || "there";
  return `Welcome to the chatroom, ${first}! I am the Tech Genius Bot. ` +
    "Be kind — no links, no phone numbers, no spam. " +
    "Check your JAMB level to see your projected score and weakest topic.";
}

/** Admin On/Off toggle input: { action: "on" | "off" }. */
export function validateBotToggle(raw: unknown):
  { ok: true; welcomeEnabled: boolean } | { ok: false; error: string } {
  const action = (raw as { action?: unknown } | null)?.action;
  if (action === "on") return { ok: true, welcomeEnabled: true };
  if (action === "off") return { ok: true, welcomeEnabled: false };
  return { ok: false, error: "Choose on or off." };
}

/**
 * Whether a queued welcome may post on this chatroom poll:
 * bot switched on, a welcome is due, and the 10-second bot
 * spacing has passed. Nothing else ever posts.
 */
export function decideWelcomePost(input: {
  welcomeEnabled: boolean;
  hasDueWelcome: boolean;
  lastBotMessageAt: Date | null;
}, now: Date = new Date()): boolean {
  if (!input.welcomeEnabled || !input.hasDueWelcome) return false;
  return !input.lastBotMessageAt ||
    now.getTime() - input.lastBotMessageAt.getTime() >= BOT_MIN_GAP_MS;
}
