/**
 * WAEC / GCE past questions — a separate bank and practice flow
 * from JAMB, on purpose.
 *
 * The WAEC bank lives as one JSON file per paper under
 * data/waec/waec-<subject-slug>-<year>-objective.json, in the
 * collection format (see the collected Maths 2024 paper): paper
 * metadata on top, then a `questions` array. One paper per
 * subject per year — WAEC and GCE are one paper, exactly as the
 * sources serve them, so the picker offers subject + year only
 * and there is no diet choice anywhere.
 *
 * What this module does NOT touch, by design:
 *
 * - The JAMB bank, mock, practice-by-subject, paywall, course
 *   picker and free-trial counters are never read or written
 *   here. WAEC has its OWN trial, on its own table (see
 *   src/lib/waecSession): 5 free WAEC test starts per
 *   non-subscriber, and 10 free questions inside a test — the
 *   same shape as the JAMB trial, counted separately, so a
 *   WAEC start never consumes a JAMB free start and a JAMB
 *   start never consumes a WAEC one. WAEC questions are served
 *   one at a time from the pinned, shuffled test (see
 *   GET /api/waec/questions), never as a whole paper, so a
 *   non-subscriber's browser never receives a question beyond
 *   the free 10.
 * - No Attempt rows are saved for WAEC. The shared Attempt
 *   table feeds the account page's per-subject averages and the
 *   retry-mistakes flow, which both assume JAMB modes and JAMB
 *   subjects — a WAEC row would mix into JAMB subject averages
 *   and offer a JAMB retry for a WAEC paper. A WAEC score and
 *   review live in the test run only (see POST /api/waec/attempts).
 *   If WAEC history is wanted later, it needs its own table.
 *
 * Quality: a paper is validated on load, and a bad paper fails
 * loudly instead of reaching a student. Questions carrying a
 * `flag` or `stemIncomplete` are EXCLUDED from the usable bank
 * — never served, never scored — and the exclusion is logged
 * (console.warn) and recorded on the paper as `skipped`, so a
 * paper that loses questions says so instead of silently
 * shrinking.
 *
 * Adopted papers (Myschool) differ from StudentFirst papers in
 * three ways, and the loader handles all three: they carry no
 * `topic` (nothing groups or filters by topic — it is only ever
 * displayed when present), no `solution` on most questions (a
 * missing solution becomes an empty string, and the review shows
 * the correct answer with no solution panel — never a blank or
 * broken one), and lowercase option keys ("a"–"d", answer "b"),
 * which are normalised to upper case on load.
 *
 * Diagrams: a question's `image` is a public path inside this
 * app (e.g. /images/waec/mathematics/2024/waec-2024-mat-obj-21.jpeg),
 * copied into public/ when the paper lands. The loader requires
 * the path to start with "/" — a figure that still points at a
 * collection working directory fails the load instead of
 * rendering a broken image.
 */

import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { practiceDurationMin } from "./jamb";

/** The WAEC bank directory, relative to the project root. */
export const WAEC_BANK_DIR = path.join(process.cwd(), "data", "waec");

/** One collected WAEC question, exactly as stored in the paper file. */
export interface WaecQuestion {
  id: string;
  number: number;
  /** The syllabus topic, when the source carries one — adopted
   * papers (Myschool) have none. Displayed only when present. */
  topic?: string;
  stem: string;
  /** Options keyed by letter, A–D (or A–E when the paper has five). */
  options: Record<string, string>;
  /** The correct option letter, e.g. "B". */
  correct: string;
  /** The worked solution, when the source carries one — adopted
   * papers (Myschool) mostly have none. The loader normalises a
   * missing solution to an empty string. */
  solution?: string;
  /** Public path of the diagram for this question, when it has one. */
  image?: string;
  /** Provenance note (e.g. a fix or a replacement) — never shown to students. */
  note?: string;
  /** A dispute or defect on this question — excluded from the usable bank. */
  flag?: string;
  /** The stem was truncated in the source display — excluded from the usable bank. */
  stemIncomplete?: boolean;
  hasDiagram?: boolean;
  diagramNote?: string;
}

/** A question the browser may see: everything needed to answer,
 * and nothing that gives the answer away — no correct letter,
 * no solution, no provenance note. */
export interface WaecClientQuestion {
  id: string;
  number: number;
  topic?: string;
  stem: string;
  options: { letter: string; text: string }[];
  image?: string;
}

/** Paper metadata, as stored in the file. */
export interface WaecPaperMeta {
  paper: string;
  subject: string;
  subjectSlug: string;
  year: number;
  type: string;
  totalQuestions: number;
  optionsObserved: number;
  source: string;
  /** Timed-test length in minutes: the practice-by-subject rule
   * — 2 minutes for every 3 questions (see practiceDurationMin
   * in ./jamb), computed from the paper's usable question count,
   * so a 50-question paper runs 33 minutes, English (80) runs
   * 53, and a 60-question language paper runs 40. A paper file
   * may carry its own `durationMin` to correct it per subject —
   * when it does, the file's value is used instead. Always set
   * on a loaded paper, never left to the caller. */
  durationMin: number;
}

/** A loaded paper: metadata, the usable questions in paper
 * order, and the questions excluded from use with their reasons. */
export interface WaecPaper extends WaecPaperMeta {
  questions: WaecQuestion[];
  skipped: { id: string; reason: string }[];
  /** How many questions the file holds, usable + skipped. */
  totalInFile: number;
}

/** The file for one paper: `waec-<subject-slug>-<year>-objective.json`. */
export function waecPaperFileName(subjectSlug: string, year: number): string {
  return `waec-${subjectSlug}-${year}-objective.json`;
}

/** Option letters in order, for a paper with `count` options (4 or 5). */
function optionLetters(count: number): string[] {
  return ["A", "B", "C", "D", "E"].slice(0, count);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/**
 * Validate one collected paper file and split it into usable
 * questions and skipped ones. Throws with a plain message on
 * anything malformed — a bad paper fails the load, never the
 * student. `fileName` is used in every message.
 */
export function validateWaecPaper(
  parsed: unknown,
  fileName: string,
): { meta: WaecPaperMeta; questions: WaecQuestion[]; skipped: { id: string; reason: string }[] } {
  if (!isRecord(parsed)) throw new Error(`${fileName}: the paper must be a JSON object.`);
  const meta = parsed as Partial<WaecPaperMeta> & Record<string, unknown>;
  if (!meta.paper || typeof meta.paper !== "string") {
    throw new Error(`${fileName}: the paper has no title.`);
  }
  if (!meta.subject || typeof meta.subject !== "string" || !meta.subject.trim()) {
    throw new Error(`${fileName}: the paper has no subject.`);
  }
  if (!meta.subjectSlug || typeof meta.subjectSlug !== "string" || !/^[a-z0-9-]+$/.test(meta.subjectSlug)) {
    throw new Error(`${fileName}: the paper has no subject slug.`);
  }
  if (!Number.isInteger(meta.year) || (meta.year as number) < 1990 || (meta.year as number) > 2100) {
    throw new Error(`${fileName}: the paper has no valid year.`);
  }
  if (meta.type !== "objective") {
    throw new Error(`${fileName}: only objective papers are served.`);
  }
  if (!Number.isInteger(meta.totalQuestions) || (meta.totalQuestions as number) < 1) {
    throw new Error(`${fileName}: the paper has no question count.`);
  }
  if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
    throw new Error(`${fileName}: the paper has no questions.`);
  }
  if (parsed.questions.length !== meta.totalQuestions) {
    throw new Error(
      `${fileName}: the file holds ${parsed.questions.length} questions, not ${meta.totalQuestions}.`,
    );
  }
  if (!Number.isInteger(meta.optionsObserved) || (meta.optionsObserved as number) < 4 || (meta.optionsObserved as number) > 5) {
    throw new Error(`${fileName}: the paper has no valid option count.`);
  }
  if (!meta.source || typeof meta.source !== "string") {
    throw new Error(`${fileName}: the paper has no source.`);
  }
  // A timed-test length may be set per paper in the file
  // metadata, to correct the default (the practice-by-subject
  // rule: 2 minutes for every 3 questions — see
  // practiceDurationMin) for a subject whose paper needs more
  // or less time. When absent the default applies; when present
  // it must be a sane number of minutes.
  if (
    meta.durationMin !== undefined &&
    (!Number.isInteger(meta.durationMin) ||
      (meta.durationMin as number) < 1 ||
      (meta.durationMin as number) > 600)
  ) {
    throw new Error(`${fileName}: the paper has no valid duration in minutes.`);
  }

  const questions: WaecQuestion[] = [];
  const skipped: { id: string; reason: string }[] = [];
  const seenIds = new Set<string>();
  const seenNumbers = new Set<number>();
  for (const raw of parsed.questions as unknown[]) {
    if (!isRecord(raw)) throw new Error(`${fileName}: a question is not an object.`);
    const q = raw as Partial<WaecQuestion> & Record<string, unknown>;
    if (!q.id || typeof q.id !== "string") {
      throw new Error(`${fileName}: a question has no id.`);
    }
    if (seenIds.has(q.id)) throw new Error(`${fileName}: duplicate question id ${q.id}.`);
    seenIds.add(q.id);
    if (!Number.isInteger(q.number) || (q.number as number) < 1 || (q.number as number) > (meta.totalQuestions as number)) {
      throw new Error(`${fileName} (${q.id}): a question has no valid number.`);
    }
    if (seenNumbers.has(q.number as number)) {
      throw new Error(`${fileName}: duplicate question number ${q.number}.`);
    }
    seenNumbers.add(q.number as number);
    // A topic is nice to have but not required: adopted papers
    // (Myschool) carry none, and nothing in the app groups or
    // filters by topic — it is only ever displayed when present.
    if (q.topic !== undefined && (typeof q.topic !== "string" || !q.topic.trim())) {
      throw new Error(`${fileName} (${q.id}): the topic must be text.`);
    }
    if (!q.stem || typeof q.stem !== "string" || !q.stem.trim()) {
      throw new Error(`${fileName} (${q.id}): a question has no text.`);
    }
    if (q.stem.length > 4000) throw new Error(`${fileName} (${q.id}): a question is too long.`);
    // Flagged or incomplete questions are never served: record
    // the reason and leave them out of the usable bank. This check
    // runs BEFORE the option validation below, because a flagged
    // question may legitimately carry fewer than four options
    // (e.g. a source that only shows three) — it must be skipped,
    // not make the whole paper fail to load.
    if (typeof q.flag === "string" && q.flag.trim()) {
      skipped.push({ id: q.id, reason: `flag: ${q.flag}` });
      continue;
    }
    if (q.stemIncomplete === true) {
      skipped.push({ id: q.id, reason: "stemIncomplete" });
      continue;
    }
    if (!isRecord(q.options)) {
      throw new Error(`${fileName} (${q.id}): a question has no options.`);
    }
    // Option keys are normalised to upper case: adopted papers
    // (Myschool) key them "a"–"d" and mark the answer "b", while
    // the app speaks in "A"–"D" everywhere. A key that collides
    // after upper-casing (both "a" and "A") is a corrupt file.
    const options: Record<string, string> = {};
    for (const [letter, text] of Object.entries(q.options)) {
      const upper = letter.toUpperCase();
      if (upper in options) {
        throw new Error(`${fileName} (${q.id}): duplicate option ${upper}.`);
      }
      options[upper] = text as string;
    }
    const letters = Object.keys(options);
    const expected = optionLetters(letters.length);
    if (
      (letters.length !== 4 && letters.length !== 5) ||
      letters.some((letter, i) => letter !== expected[i]) ||
      letters.some(
        (letter) =>
          typeof options[letter] !== "string" ||
          !options[letter].trim() ||
          options[letter].length > 500,
      )
    ) {
      throw new Error(`${fileName} (${q.id}): every question needs four or five options (A–D or A–E).`);
    }
    if (
      !q.correct ||
      typeof q.correct !== "string" ||
      !(q.correct.toUpperCase() in options)
    ) {
      throw new Error(`${fileName} (${q.id}): every question needs one correct option.`);
    }
    // A worked solution is nice to have but not required: adopted
    // papers (Myschool) carry none. A missing solution becomes an
    // empty string, and the review shows the correct answer
    // without a solution panel — never a blank or broken one.
    if (q.solution !== undefined && typeof q.solution !== "string") {
      throw new Error(`${fileName} (${q.id}): the solution must be text.`);
    }
    if (q.image !== undefined && (typeof q.image !== "string" || !q.image.startsWith("/"))) {
      throw new Error(`${fileName} (${q.id}): the image must be a public path starting with "/".`);
    }
    // Store the normalised question: upper-case option keys and
    // correct letter, and an empty string for a missing solution.
    questions.push({
      ...(q as WaecQuestion),
      options,
      correct: (q.correct as string).toUpperCase(),
      solution: (q.solution as string | undefined) ?? "",
    });
  }
  questions.sort((a, b) => a.number - b.number);
  return {
    // The timed-test length: the file's own durationMin when
    // the paper carries one, otherwise the practice-by-subject
    // rule (2 minutes for every 3 usable questions — 33 for a
    // 50-question paper, 53 for English, 40 for 60).
    meta: { ...(meta as WaecPaperMeta), durationMin: (meta.durationMin as number | undefined) ?? practiceDurationMin(questions.length) },
    questions,
    skipped,
  };
}

/** Papers are static (they change only on redeploy), so a parsed
 * paper is reused across requests instead of being re-read,
 * re-parsed and re-validated every time. A failed load is not
 * cached — the next call retries the read instead of serving the
 * same failure. */
const paperCaches = new Map<string, Promise<WaecPaper | null>>();

/**
 * Load one paper, or null when no file exists for that subject
 * and year. A corrupt file throws — it is never served as a
 * partial paper.
 */
export async function loadWaecPaper(
  subjectSlug: string,
  year: number,
  baseDir: string = WAEC_BANK_DIR,
): Promise<WaecPaper | null> {
  // The slug and year come from the URL — validate them before
  // they reach the filesystem, so a crafted path can never
  // escape the bank directory.
  if (!/^[a-z0-9-]+$/.test(subjectSlug) || !Number.isInteger(year)) return null;
  const key = `${baseDir}:${subjectSlug}:${year}`;
  const cached = paperCaches.get(key);
  if (cached) return cached;
  const loaded = loadWaecPaperUncached(subjectSlug, year, baseDir);
  paperCaches.set(key, loaded);
  loaded.catch(() => {
    if (paperCaches.get(key) === loaded) paperCaches.delete(key);
  });
  return loaded;
}

async function loadWaecPaperUncached(
  subjectSlug: string,
  year: number,
  baseDir: string,
): Promise<WaecPaper | null> {
  const fileName = waecPaperFileName(subjectSlug, year);
  const file = path.join(baseDir, fileName);
  let raw: string;
  try {
    raw = await readFile(file, "utf-8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return null;
    throw err;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`${fileName}: the paper is not valid JSON.`);
  }
  const { meta, questions, skipped } = validateWaecPaper(parsed, fileName);
  if (skipped.length > 0) {
    // The paper is served short, and the log says so: a skipped
    // question is a collection problem to fix, not a silent gap.
    console.warn(
      `WAEC paper ${fileName}: skipped ${skipped.length} question(s) — ${skipped
        .map((s) => `${s.id} (${s.reason})`)
        .join(", ")}.`,
    );
  }
  return {
    ...meta,
    questions,
    skipped,
    totalInFile: questions.length + skipped.length,
  };
}

const listCache = new Map<string, Promise<WaecPaperMeta[]>>();

/**
 * Every paper on disk, by subject then newest year first — what
 * the picker offers. A corrupt file throws, like a corrupt JAMB
 * bank: a bad paper fails loudly instead of reaching a student.
 */
export function listWaecPapers(baseDir: string = WAEC_BANK_DIR): Promise<WaecPaperMeta[]> {
  const cached = listCache.get(baseDir);
  if (cached) return cached;
  const loaded = (async () => {
    const files = (await readdir(baseDir)).filter((f) => f.startsWith("waec-") && f.endsWith(".json"));
    const metas: WaecPaperMeta[] = [];
    for (const file of files.sort()) {
      const raw = await readFile(path.join(baseDir, file), "utf-8");
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new Error(`${file}: the paper is not valid JSON.`);
      }
      const { meta } = validateWaecPaper(parsed, file);
      metas.push(meta);
    }
    metas.sort((a, b) =>
      a.subjectSlug === b.subjectSlug ? b.year - a.year : a.subject.localeCompare(b.subject),
    );
    return metas;
  })();
  listCache.set(baseDir, loaded);
  loaded.catch(() => {
    if (listCache.get(baseDir) === loaded) listCache.delete(baseDir);
  });
  return loaded;
}

/**
 * Strip a loaded paper down to what the browser may see: the
 * same questions in the same order, with the correct letter,
 * the solution and every provenance note removed. The server
 * keeps the full paper; scoring and the review ask the server.
 */
export function toWaecClientQuestions(paper: WaecPaper): WaecClientQuestion[] {
  return paper.questions.map((q) => ({
    id: q.id,
    number: q.number,
    ...(q.topic ? { topic: q.topic } : {}),
    stem: q.stem,
    options: Object.keys(q.options)
      .sort()
      .map((letter) => ({ letter, text: q.options[letter] })),
    ...(q.image !== undefined ? { image: q.image } : {}),
  }));
}

/** One answer in a WAEC submission: the question's id and the
 * chosen option letter, null when the student left it unanswered. */
export interface WaecSubmittedAnswer {
  id: string;
  chosen: string | null;
}

/** One question in the review, as the server sends it back after
 * scoring. The review holds the whole paper for a subscriber;
 * for a non-subscriber it holds only the first 10 questions of
 * their pinned test (see scoreWaecPaper's questionIds option)
 * — no score or review ever leaks beyond the free 10. */
export interface WaecReviewItem {
  id: string;
  /** Position in the order the student saw (1-based). */
  displayNumber: number;
  /** The question's number in the original paper. */
  number: number;
  topic?: string;
  stem: string;
  options: { letter: string; text: string }[];
  chosen: string | null;
  correct: string;
  /** The worked solution — empty when the source has none, in
   * which case the review shows the correct answer with no
   * solution panel. */
  solution: string;
  image?: string;
}

export interface WaecScoreResult {
  correct: number;
  total: number;
  percent: number;
  review: WaecReviewItem[];
}

/**
 * Score a finished WAEC paper, server-side: the browser sends
 * only question ids + chosen letters, and the correct letters
 * come from the loaded paper, so a tampered client cannot
 * inflate the score. Throws on an unknown question id, a
 * duplicate answer, or a chosen letter that is not one of the
 * question's options. Questions missing from the submission
 * count as unanswered.
 *
 * `options.questionIds` restricts the score and the review to
 * exactly those questions, in that order — the served (pinned,
 * shuffled) order the student saw. The scoring route uses it
 * for a non-subscriber: only the first 10 questions of their
 * pinned test are scored and reviewed, so no score or review
 * ever leaks beyond the free 10, however many answers a
 * tampered client submits. Every submitted answer is still
 * validated against the whole paper first, so an unknown id
 * is a 400 even when it sits outside the restricted set.
 */
export function scoreWaecPaper(
  paper: WaecPaper,
  answers: WaecSubmittedAnswer[],
  options?: { questionIds?: string[] },
): WaecScoreResult {
  const byId = new Map(paper.questions.map((q) => [q.id, q]));
  const seen = new Set<string>();
  const chosenById = new Map<string, string | null>();
  for (const a of answers) {
    if (!a || typeof a.id !== "string") throw new Error("Every answer needs a question id.");
    if (!byId.has(a.id)) throw new Error(`Unknown question ${a.id}.`);
    if (seen.has(a.id)) throw new Error(`Duplicate answer for ${a.id}.`);
    seen.add(a.id);
    const q = byId.get(a.id)!;
    if (a.chosen !== null && (typeof a.chosen !== "string" || !(a.chosen in q.options))) {
      throw new Error(`Invalid answer for ${a.id}.`);
    }
    chosenById.set(a.id, a.chosen);
  }
  // The questions this score covers: the restricted set when
  // one is given (in the given order), the whole paper
  // otherwise. A restricted id that is not in the paper is a
  // corrupt call, not a silent drop.
  const scoredQuestions =
    options?.questionIds !== undefined
      ? options.questionIds.map((id) => {
          const q = byId.get(id);
          if (!q) throw new Error(`Unknown question ${id}.`);
          return q;
        })
      : paper.questions;
  let correct = 0;
  const review: WaecReviewItem[] = scoredQuestions.map((q, index) => {
    const chosen = chosenById.get(q.id) ?? null;
    if (chosen !== null && chosen === q.correct) correct += 1;
    return {
      id: q.id,
      displayNumber: index + 1,
      number: q.number,
      ...(q.topic ? { topic: q.topic } : {}),
      stem: q.stem,
      options: Object.keys(q.options)
        .sort()
        .map((letter) => ({ letter, text: q.options[letter] })),
      chosen,
      correct: q.correct,
      solution: q.solution ?? "",
      ...(q.image !== undefined ? { image: q.image } : {}),
    };
  });
  const total = scoredQuestions.length;
  return {
    correct,
    total,
    percent: total > 0 ? Math.round((correct / total) * 100) : 0,
    review,
  };
}
