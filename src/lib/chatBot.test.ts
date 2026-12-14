import { describe, expect, it } from "vitest";
import {
  BOT_FALLBACK, BOT_PROMPTS, botAnswer, botPromptAt, botWelcome,
  decideBotAction, mentionsBot, validateBotDuration,
  type BotSessionState,
} from "./chatBot";

const now = new Date("2026-12-14T21:00:00Z");
const state = (over: Partial<BotSessionState> = {}): BotSessionState => ({
  active: true, endsAt: new Date(now.getTime() + 3600_000),
  nextPromptAt: new Date(now.getTime() + 60_000), hasDueQueue: false,
  lastBotMessageAt: null, promptsPosted: 1, unansweredPrompts: 0, ...over,
});

describe("bot duration", () => {
  it("accepts 30/60/120 and until-stopped, rejects others", () => {
    expect(validateBotDuration(30)).toEqual({ ok: true, minutes: 30 });
    expect(validateBotDuration("120")).toEqual({ ok: true, minutes: 120 });
    expect(validateBotDuration(null)).toEqual({ ok: true, minutes: null });
    expect(validateBotDuration("until-stopped")).toEqual({ ok: true, minutes: null });
    expect(validateBotDuration(45).ok).toBe(false);
    expect(validateBotDuration("soon").ok).toBe(false);
  });
});

describe("bot session decisions", () => {
  it("expires at end time", () => {
    expect(decideBotAction(state({ endsAt: now }), now)).toBe("expire");
  });
  it("due queue reply beats prompt", () => {
    expect(decideBotAction(state({
      hasDueQueue: true, nextPromptAt: new Date(now.getTime() - 1000),
    }), now)).toBe("reply");
  });
  it("prompt when due, capped, and paused when unanswered", () => {
    const due = new Date(now.getTime() - 1000);
    expect(decideBotAction(state({ nextPromptAt: due }), now)).toBe("prompt");
    expect(decideBotAction(state({ nextPromptAt: due, promptsPosted: 12 }), now)).toBeNull();
    expect(decideBotAction(state({ nextPromptAt: due, unansweredPrompts: 2 }), now)).toBeNull();
  });
  it("respects 10-second bot rate limit", () => {
    expect(decideBotAction(state({
      hasDueQueue: true, lastBotMessageAt: new Date(now.getTime() - 5000),
    }), now)).toBeNull();
    expect(decideBotAction(state({
      hasDueQueue: true, lastBotMessageAt: new Date(now.getTime() - 10_000),
    }), now)).toBe("reply");
  });
  it("welcome queue posts outside a session, prompts never do", () => {
    expect(decideBotAction(state({ active: false, hasDueQueue: true }), now)).toBe("reply");
    expect(decideBotAction(state({
      active: false, nextPromptAt: new Date(now.getTime() - 1000),
    }), now)).toBeNull();
  });
  it("prompts rotate without repeating until list cycles", () => {
    const seen = BOT_PROMPTS.map((_, i) => botPromptAt(i));
    expect(new Set(seen).size).toBe(BOT_PROMPTS.length);
    expect(botPromptAt(BOT_PROMPTS.length)).toBe(BOT_PROMPTS[0]);
    for (const p of BOT_PROMPTS) {
      expect(p).not.toMatch(/₦|\bfree\b/i);
    }
  });
});

describe("mention detection", () => {
  it("triggers on tags and mentions, case-insensitive", () => {
    expect(mentionsBot("@TechGeniusBot how does mock work?")).toBe(true);
    expect(mentionsBot("@Tech Genius Bot please help")).toBe(true);
    expect(mentionsBot("tech genius bot, what is offline?")).toBe(true);
    expect(mentionsBot("Bot, explain flashcards")).toBe(true);
  });
  it("normal discussion does not trigger", () => {
    expect(mentionsBot("I practised biology today, it was hard")).toBe(false);
    expect(mentionsBot("robots are interesting")).toBe(false);
  });
});

describe("welcome", () => {
  it("welcomes by first name with a helpful pointer", () => {
    const w = botWelcome("Adaeze Okafor");
    expect(w).toContain("Welcome to the chatroom, Adaeze!");
    expect(w).toContain("Tech Genius Bot");
    expect(w).not.toMatch(/₦/);
  });
});

describe("platform knowledge", () => {
  it("NECO is honestly not yet available", () => {
    const a = botAnswer("Do you have NECO past questions?");
    expect(a).toContain("not available here yet");
    expect(a).toContain("being collected");
  });
  it("JUPEB/IJMB and Play Store are not yet", () => {
    expect(botAnswer("JUPEB questions?")).toContain("not available here yet");
    expect(botAnswer("Is it on Play Store?")).toContain("no Play Store listing yet");
  });
  it("plans factual only when asked", () => {
    const a = botAnswer("How much is the subscription plan?");
    expect(a).toContain("₦500 for 7 days");
    expect(a).toContain("₦10,000 for 365 days");
    expect(botAnswer("Explain the mock please")).not.toContain("₦");
  });
  it("centre seats factual", () => {
    expect(botAnswer("How much are centre seats?")).toContain("₦2,000 per seat");
  });
  it("core features", () => {
    expect(botAnswer("How does the mock work?")).toContain("180 questions");
    expect(botAnswer("WAEC papers?")).toContain("over 200 papers");
    expect(botAnswer("offline packs?")).toContain("sync");
    expect(botAnswer("flashcards?")).toContain("flip");
    expect(botAnswer("Wounds to Wings?")).toContain("chapter");
    expect(botAnswer("parent link?")).toContain("read-only");
    expect(botAnswer("weak topic and projected score?")).toContain("weakest topic");
  });
  it("honest limits", () => {
    expect(botAnswer("Do you have live tutors?")).toContain("no live human tutors");
    expect(botAnswer("Will I surely pass, guarantee admission?")).toContain("No platform can honestly guarantee");
    expect(botAnswer("Can I upload a video file?")).toContain("images only");
  });
  it("identity and unknown fallback", () => {
    expect(botAnswer("Are you a student?")).toContain("clearly a bot");
    expect(botAnswer("What is the capital of France?")).toBeNull();
    expect(BOT_FALLBACK).toContain("techgenius872@gmail.com");
    expect(BOT_FALLBACK).toContain("not sure");
  });
});
