/** Chatroom rules shared by the API and its tests. */
export const CHAT_MAX_LENGTH = 500;
export const CHAT_PAGE_SIZE = 100;
/** One message per user every 10 seconds (owner's rule). */
export const CHAT_COOLDOWN_MS = 10_000;

/**
 * Seconds the user must still wait before posting again, based
 * on when their last message was sent. 0 means they may post
 * now — including exactly 10 seconds after the last message.
 * The API passes the latest message even if it was deleted, so
 * deleting a message does not reset the wait.
 */
export function chatCooldownRetryAfterSeconds(
  lastMessageAt: Date | null | undefined,
  nowMs: number = Date.now(),
): number {
  if (!lastMessageAt) return 0;
  const remainingMs = lastMessageAt.getTime() + CHAT_COOLDOWN_MS - nowMs;
  return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
}

export type ChatValidation = { ok: true; body: string } | { ok: false; error: string };

export function validateChatMessage(input: unknown): ChatValidation {
  const raw = (input as { body?: unknown } | null)?.body;
  if (typeof raw !== "string") return { ok: false, error: "Write a message first." };
  const body = raw.replace(/\s+/g, " ").trim();
  if (!body) return { ok: false, error: "Write a message first." };
  if (body.length > CHAT_MAX_LENGTH)
    return { ok: false, error: `Keep it under ${CHAT_MAX_LENGTH} characters.` };
  // Link spam / scam bait: no web addresses or phone-number runs.
  if (/https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|xyz|top|click|link)\b/i.test(body))
    return { ok: false, error: "Links are not allowed in the chatroom." };
  if (/(?:\+?\d[\s-]?){10,}/.test(body))
    return { ok: false, error: "Phone numbers are not allowed in the chatroom." };
  return { ok: true, body };
}
