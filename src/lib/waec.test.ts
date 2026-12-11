import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  WAEC_BANK_DIR,
  listWaecPapers,
  loadWaecPaper,
  scoreWaecPaper,
  toWaecClientQuestions,
  validateWaecPaper,
  waecPaperFileName,
  type WaecPaper,
  type WaecQuestion,
} from "./waec";

function question(overrides: Partial<WaecQuestion> = {}): WaecQuestion {
  return {
    id: "waec-mat-2024-001",
    number: 1,
    topic: "Indices",
    stem: "Multiply 3.4 × 10⁻⁵ by 7.1 × 10⁸ and leave the answer in standard form.",
    options: { A: "2.414 × 10²", B: "2.414 × 10³", C: "2.414 × 10⁴", D: "2.414 × 10⁵" },
    correct: "C",
    solution: "Answer: 2.414 × 10⁴.",
    ...overrides,
  };
}

function paper(questions: WaecQuestion[], overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    paper: "WAEC Mathematics 2024 Objective",
    subject: "Mathematics",
    subjectSlug: "mathematics",
    year: 2024,
    type: "objective",
    totalQuestions: questions.length,
    optionsObserved: 4,
    source: "studentfirst.ng/waec/mathematics/2024/objective",
    questions,
    ...overrides,
  };
}

const tempDirs: string[] = [];
async function makeTempPaper(fileName: string, contents: unknown): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "waec-test-"));
  tempDirs.push(dir);
  await writeFile(path.join(dir, fileName), JSON.stringify(contents));
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
  vi.restoreAllMocks();
});

describe("waecPaperFileName", () => {
  it("names papers waec-<slug>-<year>-objective.json", () => {
    expect(waecPaperFileName("mathematics", 2024)).toBe("waec-mathematics-2024-objective.json");
    expect(waecPaperFileName("english", 2016)).toBe("waec-english-2016-objective.json");
  });
});

describe("loadWaecPaper with the real collected paper", () => {
  it("loads WAEC Mathematics 2024: 50 usable, none skipped, numbers 1–50", async () => {
    const loaded = await loadWaecPaper("mathematics", 2024);
    expect(loaded).not.toBeNull();
    const paper = loaded as WaecPaper;
    expect(paper.subject).toBe("Mathematics");
    expect(paper.year).toBe(2024);
    expect(paper.totalQuestions).toBe(50);
    expect(paper.questions).toHaveLength(50);
    expect(paper.skipped).toEqual([]);
    expect(paper.questions.map((q) => q.number)).toEqual(
      Array.from({ length: 50 }, (_, i) => i + 1),
    );
    expect(new Set(paper.questions.map((q) => q.id)).size).toBe(50);
    for (const q of paper.questions) {
      expect(q.correct in q.options).toBe(true);
    }
  });

  it("returns null for a paper that does not exist yet", async () => {
    expect(await loadWaecPaper("chemistry", 2015)).toBeNull();
    expect(await loadWaecPaper("mathematics", 2015)).toBeNull();
  });

  it("returns null for a slug or year that cannot name a file", async () => {
    expect(await loadWaecPaper("../../etc", 2024)).toBeNull();
    expect(await loadWaecPaper("mathematics", Number.NaN)).toBeNull();
    expect(await loadWaecPaper("mathematics", 2024.5)).toBeNull();
  });

  it("serves the diagram images as public paths", async () => {
    const loaded = (await loadWaecPaper("mathematics", 2024)) as WaecPaper;
    const withImages = loaded.questions.filter((q) => q.image !== undefined);
    expect(withImages).toHaveLength(8);
    for (const q of withImages) {
      expect(q.image!.startsWith("/images/waec/mathematics/2024/")).toBe(true);
    }
  });
});

describe("loadWaecPaper with the adopted Myschool Physics paper", () => {
  it("loads WAEC Physics 2024: 49 usable, 1 flagged skipped, no topics, mostly no solutions", async () => {
    const loaded = await loadWaecPaper("physics", 2024);
    expect(loaded).not.toBeNull();
    const paper = loaded as WaecPaper;
    expect(paper.subject).toBe("Physics");
    expect(paper.year).toBe(2024);
    expect(paper.totalQuestions).toBe(50);
    expect(paper.questions).toHaveLength(49);
    expect(paper.skipped).toHaveLength(1);
    expect(paper.skipped[0].id).toBe("waec-phy-2024-031");
    expect(paper.skipped[0].reason).toContain("OPTIONS_DUPLICATE_MEANING");
    expect(paper.questions.every((q) => q.topic === undefined)).toBe(true);
    const withSolutions = paper.questions.filter((q) => q.solution && q.solution.trim() !== "");
    expect(withSolutions.map((q) => q.number).sort((a, b) => a - b)).toEqual([11, 15, 21]);
    // Lowercase option keys and correct letters are normalised to upper case.
    for (const q of paper.questions) {
      expect(Object.keys(q.options).sort()).toEqual(["A", "B", "C", "D"]);
      expect(q.correct).toMatch(/^[A-D]$/);
    }
  });

  it("serves the Physics diagram images as public paths", async () => {
    const loaded = (await loadWaecPaper("physics", 2024)) as WaecPaper;
    const withImages = loaded.questions.filter((q) => q.image !== undefined);
    expect(withImages.map((q) => q.number).sort((a, b) => a - b)).toEqual([6, 19, 22, 27, 50]);
    for (const q of withImages) {
      expect(q.image!.startsWith("/images/waec/physics/2024/")).toBe(true);
    }
  });
});

describe("loadWaecPaper with the reconciled Physics 2019 and Commerce 2020 papers", () => {
  it("loads WAEC Physics 2019: 49 usable, none skipped, restored Q25 present", async () => {
    const loaded = await loadWaecPaper("physics", 2019);
    expect(loaded).not.toBeNull();
    const paper = loaded as WaecPaper;
    expect(paper.totalQuestions).toBe(49);
    expect(paper.questions).toHaveLength(49);
    expect(paper.skipped).toEqual([]);
    const q25 = paper.questions.find((q) => q.number === 25);
    expect(q25?.id).toBe("waec-phy-2019-025");
    expect(q25?.correct).toBe("D");
    expect(Object.keys(q25?.options ?? {}).sort()).toEqual(["A", "B", "C", "D"]);
    const withImages = paper.questions.filter((q) => q.image !== undefined);
    expect(withImages.map((q) => q.number).sort((a, b) => a - b)).toEqual([11, 15, 22, 28, 38, 40, 49]);
  });

  it("loads WAEC Commerce 2020: 49 usable, flagged 3-option Q13 skipped", async () => {
    const loaded = await loadWaecPaper("commerce", 2020);
    expect(loaded).not.toBeNull();
    const paper = loaded as WaecPaper;
    expect(paper.totalQuestions).toBe(50);
    expect(paper.questions).toHaveLength(49);
    expect(paper.skipped).toHaveLength(1);
    expect(paper.skipped[0].id).toBe("waec-com-2020-013");
    expect(paper.skipped[0].reason).toContain("MISSING_OPTION");
  });
});

describe("listWaecPapers", () => {
  it("lists the papers on disk, newest first per subject", async () => {
    const listed = await listWaecPapers();
    expect(listed.length).toBeGreaterThanOrEqual(1);
    const keys = listed.map((p) => `${p.subjectSlug}-${p.year}`);
    expect(keys).toContain("mathematics-2024");
    expect(keys).toContain("physics-2024");
    // Newest first within each subject, subjects in alphabetical order.
    for (let i = 1; i < listed.length; i++) {
      const prev = listed[i - 1];
      const cur = listed[i];
      if (prev.subjectSlug === cur.subjectSlug) {
        expect(prev.year).toBeGreaterThanOrEqual(cur.year);
      } else {
        expect(prev.subjectSlug.localeCompare(cur.subjectSlug)).toBeLessThan(0);
      }
    }
  });

  it("lists every paper file on disk, and nothing else", async () => {
    const listed = await listWaecPapers();
    const files = (await readdir(WAEC_BANK_DIR)).filter(
      (f) => f.startsWith("waec-") && f.endsWith(".json"),
    );
    expect(listed.map((p) => `${p.subjectSlug}-${p.year}`).sort()).toEqual(
      files.map((f) => f.replace(/^waec-/, "").replace(/-objective\.json$/, "")).sort(),
    );
  });
});

describe("validateWaecPaper — exclusion of flagged and incomplete questions", () => {
  it("excludes flagged and stem-incomplete questions and records why", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { questions, skipped } = validateWaecPaper(
      paper([
        question(),
        question({ id: "waec-mat-2024-002", number: 2, flag: "marked answer disagrees with working" }),
        question({ id: "waec-mat-2024-003", number: 3, stemIncomplete: true }),
      ]),
      "waec-mathematics-2024-objective.json",
    );
    expect(questions.map((q) => q.id)).toEqual(["waec-mat-2024-001"]);
    expect(skipped).toEqual([
      { id: "waec-mat-2024-002", reason: "flag: marked answer disagrees with working" },
      { id: "waec-mat-2024-003", reason: "stemIncomplete" },
    ]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("skips a flagged question with fewer than four options instead of failing the paper", () => {
    // Regression: Commerce 2020 Q13 carries only three options in
    // every source and is flagged; the loader used to throw on the
    // option count before reaching the flag check, which would have
    // made the whole paper unloadable.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { questions, skipped } = validateWaecPaper(
      paper([
        question(),
        question({
          id: "waec-com-2020-002",
          number: 2,
          options: { A: "subscribe to the company's shares", B: "buy the company's products", C: "attend the company's board meeting" },
          correct: "A",
          flag: "MISSING_OPTION: no fourth option (D) exists in any source",
        }),
      ]),
      "waec-commerce-2020-objective.json",
    );
    expect(questions.map((q) => q.id)).toEqual(["waec-mat-2024-001"]);
    expect(skipped).toEqual([
      { id: "waec-com-2020-002", reason: "flag: MISSING_OPTION: no fourth option (D) exists in any source" },
    ]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("logs skipped questions when a paper is loaded from disk", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const dir = await makeTempPaper(
      "waec-mathematics-2024-objective.json",
      paper([
        question(),
        question({ id: "waec-mat-2024-002", number: 2, flag: "disputed" }),
      ]),
    );
    const loaded = await loadWaecPaper("mathematics", 2024, dir);
    expect(loaded?.questions).toHaveLength(1);
    expect(loaded?.skipped).toEqual([{ id: "waec-mat-2024-002", reason: "flag: disputed" }]);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("skipped 1 question(s) — waec-mat-2024-002 (flag: disputed)"),
    );
  });

  it("accepts a five-option paper", () => {
    const { questions } = validateWaecPaper(
      paper([
        question({
          options: { A: "1", B: "2", C: "3", D: "4", E: "5" },
          correct: "E",
        }),
      ]),
      "waec-mathematics-2024-objective.json",
    );
    expect(questions).toHaveLength(1);
  });

  it("loads a Myschool-style question with no topic and no solution", () => {
    const { questions } = validateWaecPaper(
      paper([
        {
          id: "waec-phy-2024-001",
          number: 1,
          stem: "The vacuum and silvered walls of a vacuum flask are respectively",
          options: { a: "one", b: "two", c: "three", d: "four" },
          correct: "b",
        } as unknown as WaecQuestion,
      ]),
      "waec-physics-2024-objective.json",
    );
    expect(questions).toHaveLength(1);
    expect(questions[0].topic).toBeUndefined();
    expect(questions[0].solution).toBe("");
    // Lowercase keys and answer are normalised to upper case.
    expect(Object.keys(questions[0].options)).toEqual(["A", "B", "C", "D"]);
    expect(questions[0].correct).toBe("B");
  });

  it("rejects option keys that collide after upper-casing", () => {
    expect(() =>
      validateWaecPaper(
        paper([
          question({
            options: { a: "1", A: "2", c: "3", d: "4" } as unknown as Record<string, string>,
            correct: "a",
          }),
        ]),
        "waec-physics-2024-objective.json",
      ),
    ).toThrow("duplicate option A");
  });
});

describe("validateWaecPaper — malformed papers fail loudly", () => {
  it("rejects a duplicate question id", () => {
    expect(() =>
      validateWaecPaper(
        paper([question(), question({ number: 2 })]),
        "waec-mathematics-2024-objective.json",
      ),
    ).toThrow("duplicate question id");
  });

  it("rejects a duplicate question number", () => {
    expect(() =>
      validateWaecPaper(
        paper([question(), question({ id: "waec-mat-2024-002" })]),
        "waec-mathematics-2024-objective.json",
      ),
    ).toThrow("duplicate question number");
  });

  it("rejects a correct letter that is not among the options", () => {
    expect(() =>
      validateWaecPaper(
        paper([question({ correct: "E" })]),
        "waec-mathematics-2024-objective.json",
      ),
    ).toThrow("one correct option");
  });

  it("rejects a file whose question count does not match its metadata", () => {
    expect(() =>
      validateWaecPaper(
        paper([question()], { totalQuestions: 50 }),
        "waec-mathematics-2024-objective.json",
      ),
    ).toThrow("not 50");
  });

  it("rejects an image that is not a public path", () => {
    expect(() =>
      validateWaecPaper(
        paper([question({ image: "figures/waec-2024-mat-obj-21.jpeg" })]),
        "waec-mathematics-2024-objective.json",
      ),
    ).toThrow('starting with "/"');
  });

  it("rejects a non-objective paper", () => {
    expect(() =>
      validateWaecPaper(
        paper([question()], { type: "theory" }),
        "waec-mathematics-2024-objective.json",
      ),
    ).toThrow("only objective papers");
  });

  it("throws on a corrupt JSON file instead of serving a partial paper", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "waec-test-"));
    tempDirs.push(dir);
    await writeFile(path.join(dir, "waec-mathematics-2024-objective.json"), "{not json");
    await expect(loadWaecPaper("mathematics", 2024, dir)).rejects.toThrow("not valid JSON");
  });
});

describe("toWaecClientQuestions", () => {
  it("strips the correct letter, the solution and provenance notes", async () => {
    const loaded = (await loadWaecPaper("mathematics", 2024)) as WaecPaper;
    const client = toWaecClientQuestions(loaded);
    expect(client).toHaveLength(50);
    for (const q of client) {
      expect(q).not.toHaveProperty("correct");
      expect(q).not.toHaveProperty("solution");
      expect(q).not.toHaveProperty("note");
      expect(q).not.toHaveProperty("flag");
      expect(Array.isArray(q.options)).toBe(true);
      expect(q.options.map((o) => o.letter)).toEqual(["A", "B", "C", "D"]);
    }
    // The diagram question keeps its image; a plain question carries none.
    const withImage = client.find((q) => q.number === 21)!;
    expect(withImage.image).toBe("/images/waec/mathematics/2024/waec-2024-mat-obj-21.jpeg");
    expect(client.find((q) => q.number === 1)).not.toHaveProperty("image");
  });

  it("carries no topic for an adopted Myschool paper, and upper-case option letters", async () => {
    const loaded = (await loadWaecPaper("physics", 2024)) as WaecPaper;
    const client = toWaecClientQuestions(loaded);
    expect(client).toHaveLength(49);
    for (const q of client) {
      expect(q).not.toHaveProperty("topic");
      expect(q.options.map((o) => o.letter)).toEqual(["A", "B", "C", "D"]);
    }
    expect(client.find((q) => q.number === 6)?.image).toBe(
      "/images/waec/physics/2024/waec-2024-phy-obj-06.png",
    );
  });
});

describe("scoreWaecPaper", () => {
  it("scores the real paper end to end: all correct, one wrong, none answered", async () => {
    const loaded = (await loadWaecPaper("mathematics", 2024)) as WaecPaper;
    const allCorrect = loaded.questions.map((q) => ({ id: q.id, chosen: q.correct }));
    const scored = scoreWaecPaper(loaded, allCorrect);
    expect(scored.correct).toBe(50);
    expect(scored.total).toBe(50);
    expect(scored.percent).toBe(100);
    expect(scored.review).toHaveLength(50);
    expect(scored.review[0]).toMatchObject({ id: "waec-mat-2024-001", chosen: "C", correct: "C" });
    expect(scored.review[0].solution.length).toBeGreaterThan(0);

    const oneWrong = allCorrect.map((a, i) => (i === 0 ? { ...a, chosen: "A" } : a));
    expect(scoreWaecPaper(loaded, oneWrong).correct).toBe(49);

    const noneAnswered = loaded.questions.map((q) => ({ id: q.id, chosen: null }));
    const unanswered = scoreWaecPaper(loaded, noneAnswered);
    expect(unanswered.correct).toBe(0);
    expect(unanswered.percent).toBe(0);
    expect(unanswered.review.every((r) => r.chosen === null)).toBe(true);

    // A missing answer counts as unanswered, not an error.
    expect(scoreWaecPaper(loaded, []).correct).toBe(0);
  });

  it("throws on an unknown question id, a duplicate answer, or an invalid letter", async () => {
    const loaded = (await loadWaecPaper("mathematics", 2024)) as WaecPaper;
    expect(() => scoreWaecPaper(loaded, [{ id: "waec-mat-2024-999", chosen: "A" }])).toThrow(
      "Unknown question",
    );
    expect(() =>
      scoreWaecPaper(loaded, [
        { id: "waec-mat-2024-001", chosen: "A" },
        { id: "waec-mat-2024-001", chosen: "B" },
      ]),
    ).toThrow("Duplicate answer");
    expect(() => scoreWaecPaper(loaded, [{ id: "waec-mat-2024-001", chosen: "E" }])).toThrow(
      "Invalid answer",
    );
  });

  it("review follows the shuffled pinned order, showing exactly the pick and the true correct option", async () => {
    const loaded = (await loadWaecPaper("mathematics", 2024)) as WaecPaper;
    // A shuffled attempt order, as pinned for one student.
    const pinned = [...loaded.questions].reverse();
    const answers = pinned.map((q, i) => ({
      id: q.id,
      // Answer the first shown question wrongly on purpose,
      // the rest correctly — by id, as the room submits.
      chosen: i === 0 ? (q.correct === "A" ? "B" : "A") : q.correct,
    }));
    const scored = scoreWaecPaper(loaded, answers, {
      questionIds: pinned.map((q) => q.id),
    });
    expect(scored.correct).toBe(pinned.length - 1);
    scored.review.forEach((item, i) => {
      const q = pinned[i];
      expect(item.id).toBe(q.id);
      expect(item.displayNumber).toBe(i + 1);
      expect(item.number).toBe(q.number);
      expect(item.chosen).toBe(answers[i].chosen);
      expect(item.correct).toBe(q.correct);
      // The option text beside each letter is the paper's own.
      for (const option of item.options) {
        expect(option.text).toBe(q.options[option.letter]);
      }
    });
  });

  it("scores the adopted Physics paper: 49 usable, review shows answers without solutions", async () => {
    const loaded = (await loadWaecPaper("physics", 2024)) as WaecPaper;
    const allCorrect = loaded.questions.map((q) => ({ id: q.id, chosen: q.correct }));
    const scored = scoreWaecPaper(loaded, allCorrect);
    expect(scored.correct).toBe(49);
    expect(scored.total).toBe(49);
    expect(scored.percent).toBe(100);
    expect(scored.review).toHaveLength(49);
    // No topics anywhere in the review.
    expect(scored.review.every((r) => r.topic === undefined)).toBe(true);
    // Most review items have no solution — but the correct answer is always present.
    const withSolution = scored.review.filter((r) => r.solution.trim() !== "");
    expect(withSolution.map((r) => r.number).sort((a, b) => a - b)).toEqual([11, 15, 21]);
    for (const item of scored.review) {
      expect(item.correct).toMatch(/^[A-D]$/);
    }
  });
});

describe("paper durationMin — the practice-by-subject rule", () => {
  it("defaults to 2 minutes for every 3 usable questions: 33 for 50, 32 for 49", async () => {
    const maths = (await loadWaecPaper("mathematics", 2024)) as WaecPaper;
    expect(maths.questions).toHaveLength(50);
    expect(maths.durationMin).toBe(33);
    const physics = (await loadWaecPaper("physics", 2024)) as WaecPaper;
    expect(physics.questions).toHaveLength(49);
    expect(physics.durationMin).toBe(32);
  });

  it("honours a durationMin set in the paper file, for a per-subject correction", () => {
    const { meta } = validateWaecPaper(
      paper([question()], { durationMin: 45 }),
      "waec-mathematics-2024-objective.json",
    );
    expect(meta.durationMin).toBe(45);
  });

  it("rejects a durationMin that is not a sane number of minutes", () => {
    expect(() =>
      validateWaecPaper(
        paper([question()], { durationMin: 0 }),
        "waec-mathematics-2024-objective.json",
      ),
    ).toThrow("no valid duration");
    expect(() =>
      validateWaecPaper(
        paper([question()], { durationMin: 601 }),
        "waec-mathematics-2024-objective.json",
      ),
    ).toThrow("no valid duration");
  });
});

describe("scoreWaecPaper — restricted to the free 10", () => {
  it("scores and reviews only the given ids, in the given (shuffled) order", async () => {
    const loaded = (await loadWaecPaper("mathematics", 2024)) as WaecPaper;
    // A shuffled first 10: the ids in a different order from
    // the paper, with the 5th one answered wrong.
    const firstTen = [
      "waec-mat-2024-007",
      "waec-mat-2024-003",
      "waec-mat-2024-001",
      "waec-mat-2024-010",
      "waec-mat-2024-002",
      "waec-mat-2024-004",
      "waec-mat-2024-005",
      "waec-mat-2024-006",
      "waec-mat-2024-008",
      "waec-mat-2024-009",
    ];
    const byId = new Map(loaded.questions.map((q) => [q.id, q]));
    const answers = firstTen.map((id) => ({
      id,
      chosen: id === "waec-mat-2024-002" ? "A" : (byId.get(id)!.correct as string | null),
    }));
    // A tampered client also submits answers for questions
    // outside the free 10 — they are validated, then ignored.
    const tampered = [
      ...answers,
      ...loaded.questions
        .slice(10)
        .map((q) => ({ id: q.id, chosen: q.correct as string | null })),
    ];
    const scored = scoreWaecPaper(loaded, tampered, { questionIds: firstTen });
    expect(scored.total).toBe(10);
    expect(scored.correct).toBe(9);
    expect(scored.percent).toBe(90);
    expect(scored.review.map((r) => r.id)).toEqual(firstTen);
    // The review follows the served order, not the paper order:
    // the first review item is paper question 7.
    expect(scored.review[0].number).toBe(7);
    expect(scored.review[0].correct).toBe(byId.get("waec-mat-2024-007")!.correct);
  });

  it("throws on a restricted id that is not in the paper", async () => {
    const loaded = (await loadWaecPaper("mathematics", 2024)) as WaecPaper;
    expect(() =>
      scoreWaecPaper(loaded, [], { questionIds: ["waec-mat-2024-999"] }),
    ).toThrow("Unknown question");
  });

  it("scores the whole paper when no restriction is given", async () => {
    const loaded = (await loadWaecPaper("mathematics", 2024)) as WaecPaper;
    const allCorrect = loaded.questions.map((q) => ({ id: q.id, chosen: q.correct }));
    const scored = scoreWaecPaper(loaded, allCorrect);
    expect(scored.total).toBe(50);
    expect(scored.correct).toBe(50);
  });
});

describe("loadWaecPaper caching", () => {
  it("returns the same paper on a second load", async () => {
    const first = await loadWaecPaper("mathematics", 2024);
    const second = await loadWaecPaper("mathematics", 2024);
    expect(second).toBe(first);
  });
});
