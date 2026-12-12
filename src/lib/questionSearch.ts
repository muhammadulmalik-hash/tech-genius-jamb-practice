/**
 * Question search over the JAMB bank — pure logic, no I/O.
 *
 * PAYWALL INTEGRITY (the rule this module exists to enforce):
 * search must never become a way to read the bank for free.
 * A non-subscriber's result is a PREVIEW ONLY: subject, topic
 * and a truncated stem — no options, no image, no answer, no
 * explanation — and at most FREE_SEARCH_RESULT_LIMIT previews
 * per search, with no paging past them. Matching runs over the
 * stem and topic only, never the options or explanation, so a
 * keyword cannot be used as an oracle for the answer key
 * ("does any question mention X in its explanation?").
 * A subscriber gets the full stem and options; the correct
 * answer and explanation are still not in search results —
 * those come from answering in a test and reviewing, as today.
 *
 * The search itself runs server-side over the student's
 * current question set (batch) only — see
 * src/lib/questionLookup.server.ts — so search cannot reach
 * next month's set early.
 */

import { practiceSubjectBySlug, type PracticeQuestion, type SubjectSlug } from "./jamb";

/** Previews a non-subscriber may see per search. */
export const FREE_SEARCH_RESULT_LIMIT = 10;
/** Characters of stem in a non-subscriber preview. */
export const SEARCH_PREVIEW_CHARS = 70;
/** Results per page for a subscriber. */
export const SEARCH_PAGE_SIZE = 20;
/** Deepest page a subscriber may ask for (scraping brake). */
export const SEARCH_MAX_PAGE = 25;
export const SEARCH_QUERY_MIN = 2;
export const SEARCH_QUERY_MAX = 80;
export const SEARCH_TOPIC_MAX = 120;

/** One bank question tagged with where it came from. */
export interface SearchEntry {
  subject: SubjectSlug;
  batch: number;
  question: PracticeQuestion;
}

export interface SearchQuery {
  /** Keyword text, trimmed; "" when filtering by subject/topic only. */
  q: string;
  subject: SubjectSlug | null;
  topic: string | null;
  page: number;
}

export type ParsedSearchQuery =
  | { ok: true; query: SearchQuery }
  | { ok: false; error: string };

/** Validate raw search parameters (from a URL or a form). */
export function parseSearchQuery(params: {
  q?: string | null;
  subject?: string | null;
  topic?: string | null;
  page?: string | null;
}): ParsedSearchQuery {
  const q = (params.q ?? "").trim().replace(/\s+/g, " ");
  if (q.length > SEARCH_QUERY_MAX) {
    return { ok: false, error: `Search text is too long (max ${SEARCH_QUERY_MAX} characters).` };
  }
  if (q.length === 1) {
    return { ok: false, error: `Type at least ${SEARCH_QUERY_MIN} characters to search.` };
  }
  const subjectRaw = (params.subject ?? "").trim();
  let subject: SubjectSlug | null = null;
  if (subjectRaw) {
    const found = practiceSubjectBySlug(subjectRaw);
    if (!found) return { ok: false, error: "Unknown subject." };
    subject = found.slug;
  }
  const topic = (params.topic ?? "").trim().replace(/\s+/g, " ");
  if (topic.length > SEARCH_TOPIC_MAX) {
    return { ok: false, error: "Topic filter is too long." };
  }
  if (!q && !subject && !topic) {
    return { ok: false, error: "Type a keyword, or pick a subject or topic." };
  }
  let page = 1;
  if (params.page != null && params.page !== "") {
    const n = Number(params.page);
    if (!Number.isInteger(n) || n < 1 || n > SEARCH_MAX_PAGE) {
      return { ok: false, error: "Invalid page." };
    }
    page = n;
  }
  return { ok: true, query: { q, subject, topic: topic || null, page } };
}

function normalise(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ");
}

/**
 * Score one entry against the keyword text, or null when it
 * does not match. Every keyword token must appear in the stem
 * or topic (AND search). Topic hits and whole-phrase hits rank
 * above scattered token hits. Options and explanations are
 * deliberately never searched (see header).
 */
export function scoreEntry(entry: SearchEntry, q: string): number | null {
  if (!q) return 0;
  const stem = normalise(entry.question.question);
  const topic = normalise(entry.question.topic);
  const phrase = normalise(q);
  const tokens = phrase.split(" ").filter(Boolean);
  let score = 0;
  for (const token of tokens) {
    if (topic.includes(token)) score += 3;
    else if (stem.includes(token)) score += 1;
    else return null;
  }
  if (tokens.length > 1) {
    if (topic.includes(phrase)) score += 10;
    else if (stem.includes(phrase)) score += 5;
  }
  return score;
}

/** Filter + rank entries for a parsed query. Subject/topic
 * filters are exact (topic case-insensitive); keyword is AND. */
export function searchEntries(entries: SearchEntry[], query: SearchQuery): SearchEntry[] {
  const topicNeedle = query.topic ? normalise(query.topic) : null;
  const scored: { entry: SearchEntry; score: number; index: number }[] = [];
  entries.forEach((entry, index) => {
    if (query.subject && entry.subject !== query.subject) return;
    if (topicNeedle && normalise(entry.question.topic) !== topicNeedle) return;
    const score = scoreEntry(entry, query.q);
    if (score === null) return;
    scored.push({ entry, score, index });
  });
  // Rank by score, keep bank order inside a score (stable).
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.map((s) => s.entry);
}

/** Truncate a stem to a preview: at most SEARCH_PREVIEW_CHARS
 * characters, cut at a word boundary, ellipsis when cut. A stem
 * already short enough is returned whole — it is still only a
 * stem, with no options or answer attached. */
export function previewStem(stem: string, max = SEARCH_PREVIEW_CHARS): string {
  const clean = stem.trim().replace(/\s+/g, " ");
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  const body = (lastSpace > max * 0.5 ? cut.slice(0, lastSpace) : cut).trimEnd();
  return `${body}…`;
}

/** What the browser may see for one search result. The two
 * shapes are distinct on purpose: a preview has no options
 * field at all, so nothing downstream can render what was
 * never sent. */
export type SearchResult =
  | {
      kind: "preview";
      questionId: string;
      subject: SubjectSlug;
      subjectName: string;
      batch: number;
      topic: string;
      stemPreview: string;
    }
  | {
      kind: "full";
      questionId: string;
      subject: SubjectSlug;
      subjectName: string;
      batch: number;
      topic: string;
      stem: string;
      options: [string, string, string, string];
      image?: string;
    };

export function toSearchResult(entry: SearchEntry, subscribed: boolean): SearchResult {
  const subjectName = practiceSubjectBySlug(entry.subject)?.name ?? entry.subject;
  const base = {
    questionId: entry.question.id,
    subject: entry.subject,
    subjectName,
    batch: entry.batch,
    topic: entry.question.topic,
  };
  if (!subscribed) {
    return { kind: "preview", ...base, stemPreview: previewStem(entry.question.question) };
  }
  return {
    kind: "full",
    ...base,
    stem: entry.question.question,
    options: entry.question.options,
    ...(entry.question.image !== undefined ? { image: entry.question.image } : {}),
  };
}

export interface SearchPage {
  results: SearchResult[];
  /** Total matches before the paywall/page cap. */
  totalMatches: number;
  page: number;
  /** True when more matches exist than were shown. */
  hasMore: boolean;
  subscribed: boolean;
}

/**
 * Cut ranked matches down to what this student may see:
 * non-subscribers get the first FREE_SEARCH_RESULT_LIMIT
 * previews and nothing beyond (page is ignored — there is no
 * page 2 of previews to walk the bank with); subscribers get
 * SEARCH_PAGE_SIZE full questions per page.
 */
export function paginateSearch(
  matches: SearchEntry[],
  query: SearchQuery,
  subscribed: boolean,
): SearchPage {
  if (!subscribed) {
    const shown = matches.slice(0, FREE_SEARCH_RESULT_LIMIT);
    return {
      results: shown.map((e) => toSearchResult(e, false)),
      totalMatches: matches.length,
      page: 1,
      hasMore: matches.length > shown.length,
      subscribed: false,
    };
  }
  const start = (query.page - 1) * SEARCH_PAGE_SIZE;
  const shown = matches.slice(start, start + SEARCH_PAGE_SIZE);
  return {
    results: shown.map((e) => toSearchResult(e, true)),
    totalMatches: matches.length,
    page: query.page,
    hasMore: start + shown.length < matches.length,
    subscribed: true,
  };
}
