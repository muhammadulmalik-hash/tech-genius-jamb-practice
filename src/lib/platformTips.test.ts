import { describe, expect, it } from "vitest";
import {
  PLATFORM_TIPS,
  parsePlatformTipsState,
  platformTipsStorageKey,
  serializePlatformTipsState,
} from "./platformTips";

describe("platform tips content", () => {
  it("covers mock, practice, WAEC, flashcards, offline, chatroom/inbox and parent/centre", () => {
    const ids = PLATFORM_TIPS.map((t) => t.id);
    expect(ids).toEqual([
      "welcome",
      "mock",
      "practice",
      "waec",
      "flashcards",
      "offline",
      "chatroom",
      "parent-centre",
    ]);
    for (const tip of PLATFORM_TIPS) {
      expect(tip.title.length).toBeGreaterThan(0);
      expect(tip.body.length).toBeGreaterThan(40);
      expect(tip.href.startsWith("/")).toBe(true);
      expect(tip.linkLabel.length).toBeGreaterThan(0);
    }
  });

  it("never mentions prices or cost claims", () => {
    const all = PLATFORM_TIPS.map((t) => `${t.title} ${t.body} ${t.linkLabel}`)
      .join(" ")
      .toLowerCase();
    expect(all).not.toContain("₦");
    expect(all).not.toMatch(/\bfree\b/);
    expect(all).not.toContain("subscribe");
    expect(all).not.toContain("payment");
  });
});

describe("platform tips state", () => {
  it("keys storage per account", () => {
    expect(platformTipsStorageKey("user-1")).not.toBe(
      platformTipsStorageKey("user-2"),
    );
    expect(platformTipsStorageKey("user-1")).toContain("user-1");
  });

  it("treats missing or broken storage as fresh", () => {
    expect(parsePlatformTipsState(null)).toEqual({ done: false, step: 0 });
    expect(parsePlatformTipsState("not json")).toEqual({ done: false, step: 0 });
    expect(parsePlatformTipsState("{}")).toEqual({ done: false, step: 0 });
  });

  it("round-trips done and resume step, clamped to the tip range", () => {
    expect(
      parsePlatformTipsState(serializePlatformTipsState({ done: true, step: 3 })),
    ).toEqual({ done: true, step: 3 });
    expect(parsePlatformTipsState('{"done":false,"step":99}').step).toBe(
      PLATFORM_TIPS.length - 1,
    );
    expect(parsePlatformTipsState('{"done":false,"step":-2}').step).toBe(0);
  });
});
