/**
 * Loading the question bank.
 *
 * The bank lives as JSON files in data/questions/<subject>.json —
 * one file per subject, in the exact schema in src/lib/jamb.ts.
 * These are imported on the server only (the mock and practice
 * pages are server components that assemble the exam and pass it
 * to the client exam room), and every file is validated on load:
 * a bad question fails the build rather than reaching a student.
 *
 * The full bank target is 120 English questions and 80 per other
 * subject; every bank is full (11 subjects: English plus 10).
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import { validateQuestionBank, type PracticeQuestion, type SubjectSlug } from "./jamb";

const BANK_DIR = path.join(process.cwd(), "data", "questions");

/** Load and validate one subject's bank file. */
export async function loadQuestionBank(slug: SubjectSlug): Promise<PracticeQuestion[]> {
  const file = path.join(BANK_DIR, `${slug}.json`);
  const raw = await readFile(file, "utf-8");
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error(`${slug}.json: the bank must be a JSON array.`);
  const questions = parsed as PracticeQuestion[];
  validateQuestionBank(questions, `${slug}.json`);
  return questions;
}

/** Load and validate every subject's bank file.
 * The banks are static — they change only when the site is
 * redeployed — so the parsed result is cached in memory after the
 * first load. Without this, every mock and homepage load re-read,
 * re-parsed and re-validated all 11 files (880 questions), which
 * is the slowest part of starting a test when many students load
 * the page at once. One serverless instance parses them once. */
let allBanksCache: Promise<Record<SubjectSlug, PracticeQuestion[]>> | null = null;
export function loadAllBanks(): Promise<Record<SubjectSlug, PracticeQuestion[]>> {
  if (!allBanksCache) {
    const slugs: SubjectSlug[] = [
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
    ];
    allBanksCache = Promise.all(
      slugs.map(async (slug) => [slug, await loadQuestionBank(slug)] as const),
    ).then(
      (entries) => Object.fromEntries(entries) as Record<SubjectSlug, PracticeQuestion[]>,
    );
  }
  return allBanksCache;
}
