import { describe, expect, it } from "vitest";
import { loadAllBanks } from "./questions";

describe("loadAllBanks", () => {
  it("loads all 11 subjects with the full bank each", async () => {
    const banks = await loadAllBanks();
    expect(Object.keys(banks)).toHaveLength(11);
    expect(banks.english.length).toBe(120);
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
      expect(banks[slug].length).toBe(80);
    }
  });

  it("parses the banks once and reuses them — a second load returns the same object", async () => {
    const first = await loadAllBanks();
    const second = await loadAllBanks();
    expect(second).toBe(first);
  });
});
