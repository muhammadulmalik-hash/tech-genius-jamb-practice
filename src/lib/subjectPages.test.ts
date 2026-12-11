import { describe, expect, it } from "vitest";
import { SUBJECTS } from "./jamb";
import {
  PUBLIC_PAGES,
  SITE_URL,
  SUBJECT_INDEX_SEO,
  SUBJECT_PAGE_SEOS,
  subjectSeo,
} from "./seo";
import sitemap from "@/app/sitemap";
import { generateStaticParams } from "@/app/subjects/[slug]/page";
import {
  SUBJECT_PAGE_FORBIDDEN_WORDS,
  subjectPageIntro,
  topicsFromBank,
} from "./subjectPages";

/** Which of the forbidden words appear in the text (case-insensitive). */
function forbiddenWordsFound(text: string): string[] {
  const lower = text.toLowerCase();
  return [...SUBJECT_PAGE_FORBIDDEN_WORDS].filter((word) =>
    lower.includes(word.toLowerCase()),
  );
}

describe("subject landing pages — one page per JAMB subject", () => {
  it("has exactly one page for each of the 26 subjects, and none for Wounds to Wings", () => {
    expect(SUBJECT_PAGE_SEOS).toHaveLength(SUBJECTS.length);
    expect(SUBJECTS).toHaveLength(26);
    const slugs = SUBJECT_PAGE_SEOS.map((page) => page.path.replace("/subjects/", ""));
    expect(new Set(slugs).size).toBe(slugs.length);
    expect([...slugs].sort()).toEqual(SUBJECTS.map((s) => s.slug).sort());
    expect(slugs).not.toContain("wounds-to-wings");
    for (const subject of SUBJECTS) {
      expect(subjectSeo(subject).path).toBe(`/subjects/${subject.slug}`);
    }
  });

  it("generates a static param for every subject, and only those subjects", () => {
    const params = generateStaticParams();
    expect(params.map((p) => p.slug).sort()).toEqual(
      SUBJECTS.map((s) => s.slug).sort(),
    );
  });

  it("gives every subject a unique title and description within length", () => {
    const titles = SUBJECT_PAGE_SEOS.map((page) => page.title);
    const descriptions = SUBJECT_PAGE_SEOS.map((page) => page.description);
    expect(new Set(titles).size).toBe(titles.length);
    expect(new Set(descriptions).size).toBe(descriptions.length);
    for (const subject of SUBJECTS) {
      const page = subjectSeo(subject);
      expect(page.title).toContain(subject.name);
      expect(page.title).toContain("Past Questions");
      expect(page.title.length).toBeLessThanOrEqual(90);
      expect(page.description).toContain(subject.name);
      expect(page.description.length).toBeLessThanOrEqual(160);
      expect(page.description.length).toBeGreaterThan(0);
    }
    expect(SUBJECT_INDEX_SEO.title).toContain("by Subject");
    expect(SUBJECT_INDEX_SEO.description.length).toBeLessThanOrEqual(160);
  });

  it("mentions no price and no subscription anywhere on the pages", () => {
    const pages = [SUBJECT_INDEX_SEO, ...SUBJECT_PAGE_SEOS];
    for (const page of pages) {
      expect(forbiddenWordsFound(`${page.title} ${page.description}`)).toEqual([]);
    }
    // The body copy too, for an English page and a 40-question subject.
    expect(
      forbiddenWordsFound(subjectPageIntro(SUBJECTS[0], [420, 420])),
    ).toEqual([]);
    expect(
      forbiddenWordsFound(subjectPageIntro(SUBJECTS[1], [280, 280])),
    ).toEqual([]);
  });
});

describe("subject pages in the sitemap", () => {
  it("lists the index and all 26 subject pages", () => {
    const paths = PUBLIC_PAGES.map((page) => page.path);
    expect(paths).toContain("/subjects");
    for (const subject of SUBJECTS) {
      expect(paths).toContain(`/subjects/${subject.slug}`);
    }
    expect(paths).not.toContain("/subjects/wounds-to-wings");
    // 3 existing pages + index + WAEC landing + 26 subjects.
    expect(PUBLIC_PAGES).toHaveLength(31);
    expect(paths).toContain("/waec-past-questions");
  });

  it("renders the same 31 URLs in sitemap.xml, on the custom domain", () => {
    const entries = sitemap();
    expect(entries).toHaveLength(31);
    const urls = entries.map((entry) => entry.url);
    expect(urls).toContain(`${SITE_URL}/subjects`);
    for (const subject of SUBJECTS) {
      expect(urls).toContain(`${SITE_URL}/subjects/${subject.slug}`);
    }
    expect(urls).not.toContain(`${SITE_URL}/subjects/wounds-to-wings`);
  });
});

describe("topicsFromBank — syllabus topics from the bank itself", () => {
  it("lists each topic once, in first-seen order, with its question count", () => {
    expect(
      topicsFromBank([
        { topic: "Algebra" },
        { topic: "Geometry" },
        { topic: "Algebra" },
        { topic: "Trigonometry" },
        { topic: "Geometry" },
        { topic: "Geometry" },
      ]),
    ).toEqual([
      { topic: "Algebra", count: 2 },
      { topic: "Geometry", count: 3 },
      { topic: "Trigonometry", count: 1 },
    ]);
  });

  it("returns no topics for an empty bank", () => {
    expect(topicsFromBank([])).toEqual([]);
  });
});

describe("subjectPageIntro — bank facts from the numbers", () => {
  it("states the bank size and the mock count for English", () => {
    const intro = subjectPageIntro(SUBJECTS[0], [420, 420]);
    expect(intro).toContain("Use of English");
    expect(intro).toContain("840 questions");
    expect(intro).toContain("2 sets of 420");
    expect(intro).toContain("60 Use of English questions");
    expect(intro).toContain("real JAMB past questions");
  });

  it("states the bank size and the mock count for a 40-question subject", () => {
    const intro = subjectPageIntro(SUBJECTS[1], [280, 280]);
    expect(intro).toContain("Mathematics");
    expect(intro).toContain("560 questions");
    expect(intro).toContain("2 sets of 280");
    expect(intro).toContain("40 Mathematics questions");
  });
});
