import { describe, expect, it } from "vitest";
import { CHAT_COOLDOWN_MS, chatCooldownRetryAfterSeconds, validateChatMessage } from "./chat";

describe("validateChatMessage", () => {
  it("accepts and tidies a normal message", () => {
    expect(validateChatMessage({ body: "  Who  is revising Physics? " })).toEqual({
      ok: true, body: "Who is revising Physics?",
    });
  });
  it("rejects empty and over-long messages", () => {
    expect(validateChatMessage({ body: "   " }).ok).toBe(false);
    expect(validateChatMessage({ body: "a".repeat(501) }).ok).toBe(false);
    expect(validateChatMessage(null).ok).toBe(false);
  });
  it("rejects links and phone numbers (spam brake)", () => {
    expect(validateChatMessage({ body: "join www.example.com now" }).ok).toBe(false);
    expect(validateChatMessage({ body: "call 0803 123 4567" }).ok).toBe(false);
  });
});

describe("chatCooldownRetryAfterSeconds (one message every 10 seconds)", () => {
  const sentAt = new Date("2026-12-14T07:40:00.000Z");

  it("allows the first message and one exactly 10 seconds later", () => {
    expect(CHAT_COOLDOWN_MS).toBe(10_000);
    expect(chatCooldownRetryAfterSeconds(null, sentAt.getTime())).toBe(0);
    expect(chatCooldownRetryAfterSeconds(undefined, sentAt.getTime())).toBe(0);
    expect(chatCooldownRetryAfterSeconds(sentAt, sentAt.getTime() + 10_000)).toBe(0);
    expect(chatCooldownRetryAfterSeconds(sentAt, sentAt.getTime() + 11_000)).toBe(0);
  });

  it("makes the user wait out the rest of the 10 seconds", () => {
    expect(chatCooldownRetryAfterSeconds(sentAt, sentAt.getTime())).toBe(10);
    expect(chatCooldownRetryAfterSeconds(sentAt, sentAt.getTime() + 1_000)).toBe(9);
    expect(chatCooldownRetryAfterSeconds(sentAt, sentAt.getTime() + 9_000)).toBe(1);
    // Part-seconds round up, so the wait is never understated.
    expect(chatCooldownRetryAfterSeconds(sentAt, sentAt.getTime() + 9_500)).toBe(1);
  });
});
