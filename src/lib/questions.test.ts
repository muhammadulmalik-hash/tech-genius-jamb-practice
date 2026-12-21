import { describe, expect, it } from "vitest";
import { loadAllBanks, loadQuestionBank } from "./questions";

describe("loadAllBanks", () => {
  it("loads all 26 subjects with the full bank each", async () => {
    const banks = await loadAllBanks();
    expect(Object.keys(banks)).toHaveLength(26);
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
      "agricultural-science",
      "arabic",
      "art",
      "commerce",
      "computer-studies",
      "crs",
      "french",
      "hausa",
      "history",
      "home-economics",
      "igbo",
      "islamic-studies",
      "music",
      "physical-and-health-education",
      "yoruba",
    ] as const) {
      expect(banks[slug].length).toBeGreaterThanOrEqual(280);
    }
  });

  it("parses the banks once and reuses them — a second load returns the same object", async () => {
    const first = await loadAllBanks();
    const second = await loadAllBanks();
    expect(second).toBe(first);
  });

  it("a single bank is cached too — scoring reuses it instead of re-reading the file", async () => {
    const first = await loadQuestionBank("physics", 1);
    const second = await loadQuestionBank("physics", 1);
    expect(second).toBe(first);
    const otherBatch = await loadQuestionBank("physics", 2);
    expect(otherBatch).not.toBe(first);
    expect(otherBatch).toBe(await loadQuestionBank("physics", 2));
  });
});

describe("question sets (batches)", () => {
  it("batch 2 loads the -batch2 files: a full fresh set in every subject", async () => {
    const banks = await loadAllBanks(2);
    expect(Object.keys(banks)).toHaveLength(26);
    expect(banks.english.length).toBe(420);
    const withSecondSet = [
      "english",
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
      "agricultural-science",
      "arabic",
      "art",
      "commerce",
      "computer-studies",
      "crs",
      "french",
      "hausa",
      "history",
      "home-economics",
      "igbo",
      "islamic-studies",
      "music",
      "physical-and-health-education",
      "yoruba",
    ] as const;
    for (const slug of withSecondSet.slice(1)) {
      expect(banks[slug].length).toBe(280);
    }
    // Batch 2 is a fresh set: no batch-2 question text appears in
    // batch 1. Ids are NOT the freshness check any more — the real
    // past questions keep their source ids, and the same id scheme
    // is reused across sets (e.g. geo-001 exists in both sets as a
    // different question), so only the texts prove freshness.
    const batch1 = await loadAllBanks(1);
    for (const slug of withSecondSet) {
      const texts2 = new Set(banks[slug].map((q) => q.question));
      for (const q of batch1[slug]) expect(texts2.has(q.question)).toBe(false);
    }
    // The missing-file fallback itself is still covered in
    // questions-fallback.test.ts, which fakes a batch-2 file away.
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

  it("Wounds to Wings batch 2 is a fresh set of 100, with no overlap with batch 1", async () => {
    // The novel now has a real second set, so a month-2 subscriber
    // gets 70 new questions instead of the same ones again. The
    // missing-file fallback itself is still covered in
    // questions-fallback.test.ts, which fakes the batch-2 file away.
    const batch1 = await loadQuestionBank("wounds-to-wings", 1);
    const batch2 = await loadQuestionBank("wounds-to-wings", 2);
    expect(batch2).toHaveLength(70);
    expect(batch2.every((q) => q.id.includes("-b2-"))).toBe(true);
    const ids1 = new Set(batch1.map((q) => q.id));
    const texts1 = new Set(batch1.map((q) => q.question));
    for (const q of batch2) {
      expect(ids1.has(q.id)).toBe(false);
      expect(texts1.has(q.question)).toBe(false);
    }
    // Same 12 chapters in both sets.
    const topics1 = [...new Set(batch1.map((q) => q.topic))].sort();
    const topics2 = [...new Set(batch2.map((q) => q.topic))].sort();
    expect(topics2).toEqual(topics1);
  });
});

describe("eng-gen-003 flagged explanation (wrong-explanation flag, 12 Dec 2026)", () => {
  it("keeps the verified key and explains by option content, not position", async () => {
    const english = await loadQuestionBank("english", 1);
    const q = english.find((item) => item.id === "eng-gen-003");
    expect(q).toBeDefined();
    // Key unchanged: the summary combining the unsafe-water
    // problem with treating water AND protecting sources.
    expect(q?.options[q.answer]).toContain("water must be treated and sources protected");
    const explanation = q?.explanation ?? "";
    // Content-based reasoning that survives option shuffling
    // (e.g. league delivery shuffles options per student).
    expect(explanation).toContain("cholera, typhoid and dysentery");
    expect(explanation).toContain("only some of it is");
    expect(explanation).toContain("too close to soakaway pits");
    expect(explanation).not.toMatch(/\b(first|second|third|fourth) option\b/i);
  });
});

describe("English generated summary explanations (positional-reference sweep, 21 Dec 2026)", () => {
  it("explains by option content, not position, so shuffling cannot break them", async () => {
    const english = await loadQuestionBank("english", 1);
    const generated = english.filter((item) => /^eng-gen-0(0[1-9]|[12][0-9]|3[0-5])$/.test(item.id));
    expect(generated).toHaveLength(35);
    for (const q of generated) {
      expect(q.explanation, q.id).not.toMatch(
        /\b(first|second|third|fourth|fifth) option\b|\boption [A-D]\b/i,
      );
    }
    // The ordinal form is gone from the whole batch-1 English bank.
    for (const q of english) {
      expect(q.explanation, q.id).not.toMatch(/\b(first|second|third|fourth|fifth) option\b/i);
    }
  });
});

describe("all-bank explanation sweep (positional/letter references, 21 Dec 2026)", () => {
  // Options shuffle per student, so an explanation that points at
  // an option by position ("the third option") or letter ("option
  // B", "Paramecium (A)") can describe the wrong option on a
  // student's screen. Every served bank explains by content.
  const positionalOrLetter =
    /\b(first|second|third|fourth|fifth|last)(\s+and\s+(first|second|third|fourth|fifth))?\s+(two\s+)?(options?|choices?|answers?)\b|\boptions?\s*\(?[A-E](\s+and\s+[A-E])?\)?\b|\b(choice|answer)\s+\(?[A-E]\)\b|\([A-E]\)|\bthe\s+(second|third|fourth|fifth|last)\s+(is|contradicts|covers|states|overstates)\b|\boptions?\s*\([a-e]\)(\s+and\s+\([a-e]\))?|\boption\s+[a-e]\b/;
  // Genuine content letters, judged case by case in the sweep:
  // pre-emptive "first option to buy", rhyme-scheme (A)/(B),
  // set/probability notation n(A)/P(A), alto (C) clef, unit
  // symbols (C)/(A) and temperature T(C).
  const allowlist = new Set([
    "commerce:2:com-181",
    "literature:1:lit-040",
    "literature:1:lit-202",
    "mathematics:2:mat-b2-043",
    "mathematics:2:mat-b2-277",
    "music:1:mus-021",
    "physics:2:phy-b2-193",
    "physics:2:phy-b2-001",
    "physics:2:phy-b2-077",
    "physics:1:phy-topup-032",
  ]);

  it("no explanation references an option by position or letter, in any bank or batch", async () => {
    for (const batch of [1, 2] as const) {
      const banks = await loadAllBanks(batch);
      for (const [slug, bank] of Object.entries(banks)) {
        for (const q of bank) {
          if (allowlist.has(`${slug}:${batch}:${q.id}`)) continue;
          expect(q.explanation, `${slug} batch ${batch} ${q.id}`).not.toMatch(
            positionalOrLetter,
          );
        }
      }
      const wounds = await loadQuestionBank("wounds-to-wings", batch);
      for (const q of wounds) {
        expect(q.explanation, `wounds-to-wings batch ${batch} ${q.id}`).not.toMatch(
          positionalOrLetter,
        );
      }
    }
  });
});

describe("doubtful-question review fixes (21 Dec 2026)", () => {
  // Each entry: [slug, batch, id, question match, correct option text].
  // These were surfaced by the explanation sweep: wrong keys,
  // correct answers missing from the options, duplicated options,
  // and dual-answer distractors. Pinning the correct option text
  // (not its index) survives option shuffling.
  const fixed: Array<[string, 1 | 2, string, string, string]> = [
    ["islamic-studies", 2, "irs-060", "Suhuf is to", "Ibrahim(A.S)"],
    ["economics", 1, "eco-226", "elasticity of demand", "1.20"],
    ["economics", 1, "eco-089", "equilibrium price", "₦2"],
    ["economics", 1, "eco-098", "average cost", "₦40"],
    ["economics", 1, "eco-093", "supply function", "30"],
    ["economics", 1, "eco-096", "values of E and F", "27 and 1"],
    ["economics", 1, "eco-087", "manufacturing sector", "₦108m"],
    ["economics", 1, "eco-175", "average total cost", "₦15.00"],
    ["economics", 1, "eco-091", "consumer will attain equilibrium", "K"],
    ["principles-of-accounts", 1, "poa-156", "imprest", "₦845"],
    ["principles-of-accounts", 1, "poa-055", "opening capital", "₦7,200"],
    ["principles-of-accounts", 1, "poa-070", "net profit of Y", "₦69,700"],
    ["principles-of-accounts", 1, "poa-280", "provision for bad debts", "₦844,000"],
    ["history", 1, "his-077", "federal ministers", "Alhaji Muhammadu Ribadu and Chief Festus Okotie-Eboh."],
    ["commerce", 2, "com-094", "compulsory in International trade", "Marine Insurance"],
    ["english", 1, "eng-nr-008", "defined ......", "onomatopoeia"],
    ["english", 1, "eng-top-038", "Local governments", "bye-laws"],
    ["english", 1, "eng-top-026", "lots of ......", "fast-moving luxury buses"],
    ["biology", 1, "bio-080", "biodegradable is", "sewage"],
    ["biology", 1, "bio-050", "characteristic of arthropods", "the body is covered by chitin"],
    ["biology", 1, "bio-064", "immune response", "lymphocytes"],
    ["biology", 1, "bio-105", "Alternation of generations", "mosses"],
    ["biology", 1, "bio-140", "montane vegetation", "Plateau"],
    ["biology", 1, "bio-153", "gular fold", "frighten enemies"],
    ["biology", 1, "bio-121", "noise pollution", "by siting industries away from residential areas"],
    ["biology", 1, "bio-139", "sex-limited trait", "possession of facial hair in adult humans"],
  ];

  it("keys every reviewed question to its verified correct option, with no duplicate options", async () => {
    for (const [slug, batch, id, match, correct] of fixed) {
      const bank = await loadQuestionBank(slug as never, batch);
      const q = bank.find((item) => item.id === id && item.question.includes(match));
      expect(q, `${slug} batch ${batch} ${id}`).toBeDefined();
      expect(q?.options[q.answer], `${slug} ${id}`).toBe(correct);
      expect(new Set(q?.options).size, `${slug} ${id} duplicate options`).toBe(q?.options.length);
    }
  });
});

describe("remaining known-defect review fixes (21 Dec 2026)", () => {
  const fixed: Array<[string, 1 | 2, string, string, string]> = [
    ["islamic-studies", 1, "irs-138", "earliest contact of Islam with Africa", "the Prophet Muhammad"],
    ["mathematics", 1, "mat-193", "probability of passing", "3/5"],
    ["physics", 1, "phy-125", "effective capacitance of the capacitor network", "4 microF"],
    ["physics", 1, "phy-141", "total resistance", "25 ohm"],
    ["physics", 1, "phy-280", "effective capacitance of the circuit", "1 microF"],
    ["arabic", 1, "ara-279", "الافتخار", "محمدُ الأمينُ سامبوا غساما"],
  ];

  it("keys every reviewed question to its verified correct option, with no duplicate options", async () => {
    for (const [slug, batch, id, match, correct] of fixed) {
      const bank = await loadQuestionBank(slug as never, batch);
      const q = bank.find((item) => item.id === id && item.question.includes(match));
      expect(q, `${slug} batch ${batch} ${id}`).toBeDefined();
      expect(q?.options[q.answer], `${slug} ${id}`).toBe(correct);
      expect(new Set(q?.options).size, `${slug} ${id} duplicate options`).toBe(q?.options.length);
    }
    const wounds = await loadQuestionBank("wounds-to-wings", 2);
    const team = wounds.find((item) => item.id === "ww-b2-068");
    expect(team?.options[team.answer]).toBe(
      "Dr Eze, Dr Ahmad, Dr Amaka and Dr John Kayode",
    );
    expect(new Set(team?.options).size).toBe(team?.options.length);
  });
});
