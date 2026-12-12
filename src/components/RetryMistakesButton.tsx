"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MISTAKES_STORAGE_KEY, freeRetryQuestions, wrongQuestions, type StoredMistakes } from "@/lib/mistakes";
import type { AssembledExam, ExamQuestion, SubjectSlug } from "@/lib/jamb";

/**
 * "Retry mistakes" for one saved attempt on the account page.
 * Loads the attempt through GET /api/attempts/[id] — or, for a
 * synced offline-pack test, GET /api/offline-packs/attempts/[id],
 * which returns the same shape — picks out the
 * questions the student got wrong or left unanswered, stores them
 * in sessionStorage, and opens the retry room. The button only
 * renders for attempts that have wrong answers.
 */
export default function RetryMistakesButton({
  attemptId,
  offline = false,
}: {
  attemptId: string;
  offline?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        offline
          ? `/api/offline-packs/attempts/${attemptId}`
          : `/api/attempts/${attemptId}`,
      );
      if (!res.ok) throw new Error("Could not load that session.");
      const data = (await res.json()) as {
        mode?: unknown;
        title?: unknown;
        questions?: unknown;
        answers?: unknown;
        subscribed?: unknown;
      };
      if (
        (data.mode !== "mock" && data.mode !== "practice") ||
        typeof data.title !== "string" ||
        !Array.isArray(data.questions) ||
        !Array.isArray(data.answers)
      ) {
        throw new Error("Could not load that session.");
      }
      const questions = data.questions as ExamQuestion[];
      const answers = data.answers as (number | null)[];
      // Rebuild the exam the attempt was taken from, grouped by
      // subject the way it was assembled, so the wrong questions
      // keep their subject tags.
      const sectionMap = new Map<SubjectSlug, ExamQuestion[]>();
      for (const q of questions) {
        const list = sectionMap.get(q.subject);
        if (list) list.push(q);
        else sectionMap.set(q.subject, [q]);
      }
      const exam: AssembledExam = {
        mode: data.mode,
        title: data.title,
        durationMin: null,
        sections: [...sectionMap.entries()].map(([subject, qs]) => ({
          subject,
          questions: qs,
        })),
        questions,
      };
      // Subscribers retry everything they got wrong; anyone else
      // retries only the wrong ones from their 10 free answers.
      // A missing flag counts as not subscribed.
      const wrong =
        data.subscribed === true
          ? wrongQuestions(exam, answers)
          : freeRetryQuestions(exam, answers);
      const stored: StoredMistakes = { questions: wrong, attemptTitle: data.title };
      sessionStorage.setItem(MISTAKES_STORAGE_KEY, JSON.stringify(stored));
      router.push("/practice/mistakes");
    } catch {
      setError("Could not load that session — please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={handleClick}
        disabled={busy}
      >
        {busy ? "Loading…" : "Retry mistakes"}
      </button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </span>
  );
}
