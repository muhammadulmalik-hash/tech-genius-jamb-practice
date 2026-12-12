import { describe, expect, it } from "vitest";
import {
  buildGroundedExplanation,
  explanationMonthKey,
  explanationSourceFingerprint,
  fairUse,
  getExplanationProvider,
  EXPLANATION_MONTHLY_LIMIT,
} from "./groundedExplanation";

const question = {
  options: ["Roots", "Leaves", "Stem", "Flower"] as [string, string, string, string],
  answer: 1,
  topic: "Photosynthesis",
  explanation:
    "Photosynthesis happens mainly in the leaves. The leaf contains chlorophyll. Chlorophyll traps sunlight for the reaction.",
};

describe("grounded explanations", () => {
  it("names the verified answer and steps the existing explanation", () => {
    const out = buildGroundedExplanation(question);
    expect(out.correctOption).toBe("B — Leaves");
    expect(out.headline).toContain("B — Leaves");
    expect(out.steps).toHaveLength(3);
    expect(out.source).toBe("verified-explanation");
    expect(out.simplerExample).toContain("Photosynthesis happens mainly in the leaves.");
  });

  it("simple style shortens steps but never changes the answer", () => {
    const out = buildGroundedExplanation(question, "simple");
    expect(out.correctOption).toBe("B — Leaves");
    expect(out.steps.length).toBeLessThanOrEqual(3);
  });

  it("no explanation saved: says so, invents nothing, still names the key", () => {
    const out = buildGroundedExplanation({ ...question, explanation: undefined });
    expect(out.source).toBe("answer-only");
    expect(out.steps).toEqual([]);
    expect(out.headline).toContain("B — Leaves");
    expect(out.simplerExample).toContain("rather say that than invent one");
  });

  it("fingerprint changes when the key or explanation is corrected", () => {
    const before = explanationSourceFingerprint(question);
    expect(explanationSourceFingerprint(question)).toBe(before);
    expect(explanationSourceFingerprint({ ...question, answer: 0 })).not.toBe(before);
    expect(
      explanationSourceFingerprint({ ...question, explanation: "Corrected text." }),
    ).not.toBe(before);
  });

  it("fair-use counter is transparent and floors at zero", () => {
    expect(fairUse(0)).toEqual({ used: 0, limit: EXPLANATION_MONTHLY_LIMIT, remaining: EXPLANATION_MONTHLY_LIMIT });
    expect(fairUse(EXPLANATION_MONTHLY_LIMIT + 5).remaining).toBe(0);
  });

  it("month key follows WAT", () => {
    // 2026-12-31 23:30 UTC is already 2027-01-01 in Lagos.
    expect(explanationMonthKey(new Date("2026-12-31T23:30:00Z"))).toBe("2027-01");
    expect(explanationMonthKey(new Date("2026-12-12T11:00:00Z"))).toBe("2026-12");
  });

  it("no AI provider exists, flag on or off — no spend path", () => {
    expect(getExplanationProvider({})).toBeNull();
    expect(getExplanationProvider({ EXPLAIN_AI_PROVIDER_ENABLED: "true" })).toBeNull();
  });
});
