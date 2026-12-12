import { readFile } from "node:fs/promises";
import path from "node:path";
import { validateQuestionBank, type PracticeQuestion } from "./jamb";
import { NOVEL_MASTERY_FILES } from "./novelChapters";

let cache: Promise<PracticeQuestion[]> | null = null;

/** Every novel question across both rotating sets + mastery files.
 * Missing mastery file = skipped (slice can ship in parts). */
export function loadAllNovelQuestions(): Promise<PracticeQuestion[]> {
  if (cache) return cache;
  cache = (async () => {
    const all: PracticeQuestion[] = [];
    const seen = new Set<string>();
    for (const file of NOVEL_MASTERY_FILES) {
      let raw: string;
      try {
        raw = await readFile(path.join(process.cwd(), "data", "questions", file), "utf-8");
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === "ENOENT") continue;
        throw err;
      }
      const parsed = JSON.parse(raw) as PracticeQuestion[];
      validateQuestionBank(parsed, file);
      for (const q of parsed) {
        if (!seen.has(q.id)) { seen.add(q.id); all.push(q); }
      }
    }
    return all;
  })();
  cache.catch(() => { cache = null; });
  return cache;
}
