import { describe, expect, it } from "vitest";
import { botWelcome, decideWelcomePost, validateBotToggle } from "@/lib/chatBot";

const now = new Date("2026-12-15T03:10:00Z");

describe("welcome-only bot", () => {
  it("welcomes by first name, clearly a bot, no tag/ask wording", () => {
    const w = botWelcome("Adaeze Chiamaka Okafor");
    expect(w).toContain("Welcome to the chatroom, Adaeze!");
    expect(w).toContain("Tech Genius Bot");
    expect(w).not.toContain("@TechGeniusBot");
    expect(w.toLowerCase()).not.toContain("ask");
    expect(botWelcome("  ")).toContain("Welcome to the chatroom, there!");
  });

  it("toggle accepts only on/off, rejects session actions", () => {
    expect(validateBotToggle({ action: "on" })).toEqual({ ok: true, welcomeEnabled: true });
    expect(validateBotToggle({ action: "off" })).toEqual({ ok: true, welcomeEnabled: false });
    for (const bad of [{ action: "start" }, { action: "stop" }, { durationMinutes: 60 }, {}, null, "on"])
      expect(validateBotToggle(bad).ok).toBe(false);
  });

  it("posts a due welcome only when On", () => {
    const base = { hasDueWelcome: true, lastBotMessageAt: null };
    expect(decideWelcomePost({ ...base, welcomeEnabled: true }, now)).toBe(true);
    expect(decideWelcomePost({ ...base, welcomeEnabled: false }, now)).toBe(false);
    expect(decideWelcomePost({ welcomeEnabled: true, hasDueWelcome: false, lastBotMessageAt: null }, now)).toBe(false);
  });

  it("keeps 10-second bot spacing between welcomes", () => {
    const recent = new Date(now.getTime() - 9_999);
    const old = new Date(now.getTime() - 10_000);
    expect(decideWelcomePost({ welcomeEnabled: true, hasDueWelcome: true, lastBotMessageAt: recent }, now)).toBe(false);
    expect(decideWelcomePost({ welcomeEnabled: true, hasDueWelcome: true, lastBotMessageAt: old }, now)).toBe(true);
  });
});
