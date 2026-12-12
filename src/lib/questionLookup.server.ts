/**
 * Server-side question lookup for search, bookmarks and
 * reports. SERVER ONLY (reads the bank files via ./questions).
 *
 * Search reads ONE set — the student's current rotating set —
 * so it can never reach next month's questions early. A
 * bookmark or report names its set explicitly, so it still
 * resolves after the rotation moves on.
 */

import { PRACTICE_SUBJECTS, type SubjectSlug } from "./jamb";
import { QUESTION_BATCH_COUNT, loadAllBanks, loadQuestionBank } from "./questions";
import type { SearchEntry } from "./questionSearch";

/** Every searchable question in one set, optionally one subject. */
export async function loadSearchEntries(
  batch: number,
  subject: SubjectSlug | null,
): Promise<SearchEntry[]> {
  if (subject) {
    const bank = await loadQuestionBank(subject, batch);
    return bank.map((question) => ({ subject, batch, question }));
  }
  const banks = await loadAllBanks(batch);
  const entries: SearchEntry[] = [];
  for (const s of PRACTICE_SUBJECTS) {
    // loadAllBanks covers the 26 mock subjects; the novel is
    // practice-only, so load it on demand like the practice page.
    const bank = banks[s.slug] ?? (await loadQuestionBank(s.slug, batch));
    for (const question of bank) entries.push({ subject: s.slug, batch, question });
  }
  return entries;
}

/** The topics of one subject in one set, for the filter list. */
export async function loadSubjectTopics(
  subject: SubjectSlug,
  batch: number,
): Promise<string[]> {
  const bank = await loadQuestionBank(subject, batch);
  return [...new Set(bank.map((q) => q.topic))].sort((a, b) => a.localeCompare(b));
}

/** One exact question, or null when the ref names nothing. */
export async function findQuestion(
  subject: SubjectSlug,
  batch: number,
  questionId: string,
): Promise<SearchEntry | null> {
  if (!Number.isInteger(batch) || batch < 1 || batch > QUESTION_BATCH_COUNT) return null;
  const bank = await loadQuestionBank(subject, batch);
  const question = bank.find((q) => q.id === questionId);
  return question ? { subject, batch, question } : null;
}

/**
 * Resolve a report that does not know its set (filed from the
 * exam room): the entry when the id exists in exactly one set,
 * "ambiguous" when it exists in several (the report is still
 * stored, with batch null and a stem snapshot), null when it
 * exists in none (not a real question — refuse the report).
 */
export async function resolveQuestionAnyBatch(
  subject: SubjectSlug,
  questionId: string,
): Promise<SearchEntry | "ambiguous" | null> {
  const found: SearchEntry[] = [];
  for (let batch = 1; batch <= QUESTION_BATCH_COUNT; batch++) {
    const entry = await findQuestion(subject, batch, questionId);
    if (entry) found.push(entry);
  }
  if (found.length === 0) return null;
  if (found.length > 1) {
    // Same id, same stem in both sets (a carried-over question)
    // is still one question for review purposes.
    const stems = new Set(found.map((e) => e.question.question));
    if (stems.size > 1) return "ambiguous";
  }
  return found[0];
}
