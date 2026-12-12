import { describe, expect, it } from "vitest";
import {
  FREE_SEARCH_RESULT_LIMIT,
  SEARCH_PREVIEW_CHARS,
  paginateSearch,
  parseSearchQuery,
  previewStem,
  searchEntries,
  toSearchResult,
  type SearchEntry,
} from "./questionSearch";
import type { PracticeQuestion } from "./jamb";

function q(id: string, topic: string, question: string, extra: Partial<PracticeQuestion> = {}): PracticeQuestion {
  return {
    id,
    topic,
    question,
    options: ["alpha", "beta", "gamma", "delta"],
    answer: 1,
    explanation: "secret explanation mentioning zymurgy",
    ...extra,
  };
}

const entries: SearchEntry[] = [
  { subject: "biology", batch: 1, question: q("bio-1", "Photosynthesis", "Which pigment absorbs light for photosynthesis in leaves?") },
  { subject: "biology", batch: 1, question: q("bio-2", "Ecology", "In a food chain, photosynthesis is carried out by the") },
  { subject: "chemistry", batch: 1, question: q("che-1", "Acids, Bases and Salts", "Which acid is present in vinegar?") },
  { subject: "mathematics", batch: 1, question: q("mat-1", "Algebra", "Solve the simultaneous equation x + y = 5 and x - y = 1") },
];

function parsed(params: Parameters<typeof parseSearchQuery>[0]) {
  const r = parseSearchQuery(params);
  if (!r.ok) throw new Error(r.error);
  return r.query;
}

describe("parseSearchQuery", () => {
  it("accepts keyword, subject and topic filters", () => {
    expect(parsed({ q: " photosynthesis ", subject: "biology", topic: "Ecology" })).toEqual({
      q: "photosynthesis",
      subject: "biology",
      topic: "Ecology",
      page: 1,
    });
  });

  it("rejects empty, one-character and overlong searches", () => {
    expect(parseSearchQuery({}).ok).toBe(false);
    expect(parseSearchQuery({ q: "x" }).ok).toBe(false);
    expect(parseSearchQuery({ q: "x".repeat(81) }).ok).toBe(false);
  });

  it("rejects unknown subjects and bad pages", () => {
    expect(parseSearchQuery({ subject: "alchemy" }).ok).toBe(false);
    expect(parseSearchQuery({ q: "acid", page: "0" }).ok).toBe(false);
    expect(parseSearchQuery({ q: "acid", page: "999" }).ok).toBe(false);
    expect(parseSearchQuery({ q: "acid", page: "2" }).ok).toBe(true);
  });

  it("allows browsing by subject alone", () => {
    expect(parsed({ subject: "biology" }).q).toBe("");
  });
});

describe("searchEntries", () => {
  it("matches keywords in stem and topic, topic hits first", () => {
    const hits = searchEntries(entries, parsed({ q: "photosynthesis" }));
    expect(hits.map((h) => h.question.id)).toEqual(["bio-1", "bio-2"]);
  });

  it("requires every keyword token (AND search)", () => {
    const hits = searchEntries(entries, parsed({ q: "simultaneous equation" }));
    expect(hits.map((h) => h.question.id)).toEqual(["mat-1"]);
    expect(searchEntries(entries, parsed({ q: "simultaneous photosynthesis" }))).toEqual([]);
  });

  it("never matches options or explanations (no answer-key oracle)", () => {
    // "zymurgy" appears only in explanations, "alpha" only in options.
    expect(searchEntries(entries, parsed({ q: "zymurgy" }))).toEqual([]);
    expect(searchEntries(entries, parsed({ q: "alpha" }))).toEqual([]);
  });

  it("filters by subject and exact topic", () => {
    expect(
      searchEntries(entries, parsed({ subject: "biology" })).map((h) => h.question.id),
    ).toEqual(["bio-1", "bio-2"]);
    expect(
      searchEntries(entries, parsed({ subject: "biology", topic: "ecology" })).map(
        (h) => h.question.id,
      ),
    ).toEqual(["bio-2"]);
    expect(searchEntries(entries, parsed({ q: "photosynthesis", subject: "chemistry" }))).toEqual(
      [],
    );
  });
});

describe("paywall preview", () => {
  it("truncates long stems at a word boundary with an ellipsis", () => {
    const stem = "word ".repeat(40).trim();
    const preview = previewStem(stem);
    expect(preview.length).toBeLessThanOrEqual(SEARCH_PREVIEW_CHARS + 1);
    expect(preview.endsWith("…")).toBe(true);
    expect(stem.startsWith(preview.slice(0, -1))).toBe(true);
  });

  it("keeps a short stem whole but still preview-shaped", () => {
    expect(previewStem("What is 2 + 2?")).toBe("What is 2 + 2?");
  });

  it("non-subscriber result carries no options, image, answer or explanation", () => {
    const entry: SearchEntry = {
      subject: "biology",
      batch: 2,
      question: q("bio-9", "Cells", "A very long stem ".repeat(20), { image: "https://x/y.png" }),
    };
    const result = toSearchResult(entry, false);
    expect(result.kind).toBe("preview");
    expect(Object.keys(result).sort()).toEqual(
      ["batch", "kind", "questionId", "stemPreview", "subject", "subjectName", "topic"].sort(),
    );
    const serialised = JSON.stringify(result);
    expect(serialised).not.toContain("alpha");
    expect(serialised).not.toContain("zymurgy");
    expect(serialised).not.toContain("x/y.png");
  });

  it("subscriber result is full stem + options, still no answer key", () => {
    const result = toSearchResult(entries[0], true);
    expect(result.kind).toBe("full");
    if (result.kind !== "full") throw new Error("expected full");
    expect(result.stem).toContain("photosynthesis");
    expect(result.options).toHaveLength(4);
    expect(JSON.stringify(result)).not.toContain("zymurgy");
    expect("answer" in result).toBe(false);
  });

  it("non-subscribers get at most the free limit and cannot page past it", () => {
    const many: SearchEntry[] = Array.from({ length: 50 }, (_, i) => ({
      subject: "biology",
      batch: 1,
      question: q(`bio-${i}`, "Cells", `Cell question number ${i} about the nucleus and cytoplasm`),
    }));
    const page1 = paginateSearch(many, parsed({ q: "cell" }), false);
    expect(page1.results).toHaveLength(FREE_SEARCH_RESULT_LIMIT);
    expect(page1.totalMatches).toBe(50);
    expect(page1.hasMore).toBe(true);
    // Page 2 asked for, page 1 previews returned — no walking.
    const page2 = paginateSearch(many, parsed({ q: "cell", page: "2" }), false);
    expect(page2.page).toBe(1);
    expect(page2.results.map((r) => r.questionId)).toEqual(
      page1.results.map((r) => r.questionId),
    );
  });

  it("subscribers page through full results 20 at a time", () => {
    const many: SearchEntry[] = Array.from({ length: 45 }, (_, i) => ({
      subject: "biology",
      batch: 1,
      question: q(`bio-${i}`, "Cells", `Cell question ${i}`),
    }));
    const p2 = paginateSearch(many, parsed({ q: "cell", page: "2" }), true);
    expect(p2.results).toHaveLength(20);
    expect(p2.results[0].questionId).toBe("bio-20");
    expect(p2.hasMore).toBe(true);
    const p3 = paginateSearch(many, parsed({ q: "cell", page: "3" }), true);
    expect(p3.results).toHaveLength(5);
    expect(p3.hasMore).toBe(false);
  });
});
