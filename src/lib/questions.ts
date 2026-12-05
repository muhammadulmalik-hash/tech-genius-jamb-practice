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
 * Question sets (batches): Batch 1 is the original bank
 * (<subject>.json). Later batches of fresh questions live at
 * <subject>-batch<N>.json — same subjects, same topics, new
 * questions. Which set a student practises from is automatic
 * (see getQuestionBatch in ./subscription): the sets rotate
 * continuously, one per subscription month — Set 1 in month 1,
 * Set 2 in month 2, Set 1 again in month 3, and so on. When a
 * new batch is added, set the count below to the number of
 * COMPLETE batches only — never count a partial batch, or
 * students would meet an unfinished set — and the new set joins
 * the rotation on its own: with 3 sets, month 3 → Set 3,
 * month 4 → Set 1. There is no button anywhere.
 *
 * The full bank target is 120 English questions and 80 per other
 * subject; every bank is full (26 subjects: English plus 25).
 * The practice-only novel subject ("Lekki Headmaster") has two
 * sets of 100 questions each, like the other subjects' two sets.
 * Any subject with no file for a later set yet falls back to
 * Set 1 for that set (see loadQuestionBank) instead of failing.
 */

/** How many complete question sets exist. Batch 1 + Batch 2. */
export const QUESTION_BATCH_COUNT = 2;

import { readFile } from "node:fs/promises";
import path from "node:path";
import { validateQuestionBank, type PracticeQuestion, type SubjectSlug } from "./jamb";

const BANK_DIR = path.join(process.cwd(), "data", "questions");

/** The file for one subject's set: batch 1 is `<slug>.json`, later sets are `<slug>-batch<N>.json`. */
export function bankFileName(slug: SubjectSlug, batch: number): string {
  if (!Number.isInteger(batch) || batch < 1 || batch > QUESTION_BATCH_COUNT) {
    throw new Error(`Unknown question set ${batch} — there are ${QUESTION_BATCH_COUNT} sets.`);
  }
  return batch === 1 ? `${slug}.json` : `${slug}-batch${batch}.json`;
}

/** One subject's bank, cached per set like loadAllBanks: the
 * banks are static (they change only on redeploy), so a parsed
 * bank is reused across requests instead of being re-read,
 * re-parsed and re-validated every time a test is scored.
 * Without this, every POST /api/attempts re-read up to 8 bank
 * files (one per subject per set) just to look the submitted
 * answers up. A failed load is not cached — the next call
 * retries the read instead of serving the same failure. */
const bankCaches = new Map<string, Promise<PracticeQuestion[]>>();
export async function loadQuestionBank(
  slug: SubjectSlug,
  batch = 1,
): Promise<PracticeQuestion[]> {
  const key = `${slug}:${batch}`;
  const cached = bankCaches.get(key);
  if (cached) return cached;
  const loaded = loadQuestionBankUncached(slug, batch);
  bankCaches.set(key, loaded);
  loaded.catch(() => {
    if (bankCaches.get(key) === loaded) bankCaches.delete(key);
  });
  return loaded;
}

/** Load and validate one subject's bank file, from the given set.
 * A subject with no file for a later set yet falls back to Set 1
 * for that set instead of failing. A bad set number still throws,
 * and a corrupt file still throws; only a missing later-set file
 * falls back. */
async function loadQuestionBankUncached(
  slug: SubjectSlug,
  batch = 1,
): Promise<PracticeQuestion[]> {
  const fileName = bankFileName(slug, batch);
  const file = path.join(BANK_DIR, fileName);
  try {
    const raw = await readFile(file, "utf-8");
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error(`${fileName}: the bank must be a JSON array.`);
    const questions = parsed as PracticeQuestion[];
    validateQuestionBank(questions, fileName);
    return questions;
  } catch (err) {
    if (batch > 1 && (err as NodeJS.ErrnoException)?.code === "ENOENT") {
      return loadQuestionBank(slug, 1);
    }
    throw err;
  }
}

/** Load and validate every subject's bank file, from the given set.
 * Only the 26 mock subjects are loaded here — the practice-only
 * novel is never part of a mock, so the practice page loads its
 * bank on demand (see loadQuestionBank).
 * The banks are static — they change only when the site is
 * redeployed — so the parsed result is cached in memory after the
 * first load. Without this, every mock and homepage load re-read,
 * re-parsed and re-validated all 26 files, which
 * is the slowest part of starting a test when many students load
 * the page at once. One serverless instance parses them once. The
 * cache is per set, so switching sets loads the other files. */
const allBanksCaches = new Map<number, Promise<Record<SubjectSlug, PracticeQuestion[]>>>();
export function loadAllBanks(batch = 1): Promise<Record<SubjectSlug, PracticeQuestion[]>> {
  const cached = allBanksCaches.get(batch);
  if (cached) return cached;
  const loaded = (async () => {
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
    ];
    const entries = await Promise.all(
      slugs.map(async (slug) => [slug, await loadQuestionBank(slug, batch)] as const),
    );
    return Object.fromEntries(entries) as Record<SubjectSlug, PracticeQuestion[]>;
  })();
  allBanksCaches.set(batch, loaded);
  return loaded;
}
