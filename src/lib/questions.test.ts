import { describe, expect, it } from "vitest";
import { loadAllBanks, loadQuestionBank } from "./questions";

describe("loadAllBanks", () => {
  it("loads all 11 subjects with the full bank each", async () => {
    const banks = await loadAllBanks();
    expect(Object.keys(banks)).toHaveLength(11);
    // Floors, not exact counts: the banks grow toward the 3000
    // target, so the next batch must not break this test.
    expect(banks.english.length).toBeGreaterThanOrEqual(320);
    for (const slug of [
      "mathematics",
      "physics",
      "chemistry",
      "biology",
      "economics",
      "government",
      "literature",
      "geography",
      "principles-of-accounts",
      "statistics",
    ] as const) {
      expect(banks[slug].length).toBeGreaterThanOrEqual(280);
    }
  });

  it("parses the banks once and reuses them — a second load returns the same object", async () => {
    const first = await loadAllBanks();
    const second = await loadAllBanks();
    expect(second).toBe(first);
  });
});

describe("question sets (batches)", () => {
  it("batch 2 loads the -batch2 files: a full fresh set in every subject", async () => {
    const banks = await loadAllBanks(2);
    expect(Object.keys(banks)).toHaveLength(11);
    expect(banks.english.length).toBe(320);
    for (const slug of [
      "mathematics",
      "physics",
      "chemistry",
      "biology",
      "economics",
      "government",
      "literature",
      "geography",
      "principles-of-accounts",
      "statistics",
    ] as const) {
      expect(banks[slug].length).toBe(280);
    }
    // Every batch-2 id carries the -b2- marker, and no batch-2
    // question is a batch-1 question.
    const batch1 = await loadAllBanks(1);
    for (const slug of Object.keys(banks) as (keyof typeof banks)[]) {
      const ids2 = new Set(banks[slug].map((q) => q.id));
      expect([...ids2].every((id) => id.includes("-b2-"))).toBe(true);
      for (const q of batch1[slug]) expect(ids2.has(q.id)).toBe(false);
      const texts2 = new Set(banks[slug].map((q) => q.question));
      for (const q of batch1[slug]) expect(texts2.has(q.question)).toBe(false);
    }
  });

  it("batch 2 is cached per set — a second load returns the same object, different from batch 1", async () => {
    const first = await loadAllBanks(2);
    const second = await loadAllBanks(2);
    expect(second).toBe(first);
    expect(first).not.toBe(await loadAllBanks(1));
  });

  it("an unknown set throws instead of silently serving batch 1", async () => {
    await expect(loadQuestionBank("english", 3)).rejects.toThrow("Unknown question set 3");
    await expect(loadQuestionBank("english", 0)).rejects.toThrow("Unknown question set 0");
    await expect(loadAllBanks(99)).rejects.toThrow("Unknown question set 99");
  });

  it("a subject with no batch-2 file falls back to batch 1", async () => {
    // Lekki Headmaster has one set only, so a month-2 subscriber
    // gets the same 100 questions instead of an error.
    const batch1 = await loadQuestionBank("lekki-headmaster", 1);
    const batch2 = await loadQuestionBank("lekki-headmaster", 2);
    expect(batch2).toHaveLength(100);
    expect(batch2.map((q) => q.id)).toEqual(batch1.map((q) => q.id));
    // The fallback is only for a missing later-set file: a bad set
    // number still throws (see the test above).
  });
});
