import { describe, expect, it } from "vitest";
import { loadAllBanks } from "./questions";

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
