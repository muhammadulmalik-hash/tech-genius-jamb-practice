"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import ExamRoom from "@/components/ExamRoom";
import QuestionImage from "@/components/QuestionImage";
import {
  practiceSubjectBySlug,
  type ClientQuestion,
} from "@/lib/jamb";
import type { ExamShell } from "@/lib/examDelivery";
import {
  LEVEL_DIAGNOSTIC_INDICES,
  LEVEL_DIAGNOSTIC_ORDER,
  type LevelDiagnosis,
} from "@/lib/levelCheck";
import { loadInProgress, saveInProgress } from "@/lib/inProgress";
import { formatNaira } from "@/lib/pricing";

/**
 * The level-check room: the designed first 10 questions of the
 * student's pinned mock, one at a time, then the diagnosis and
 * the paywall framed as finishing this mock.
 *
 * Stems come from GET /api/exam-questions by index into the pin,
 * exactly like the exam room — the free view budget is spent on
 * these 10 and the server refuses an 11th stem. Answers are
 * saved into the mock's in-progress session as they are given,
 * so subscribing and returning continues the SAME mock with
 * these answers in place (see ContinueLevelMock below), and a
 * paywalled returner in this browser sees their projection
 * again instead of a fresh start. No correct answer is ever
 * shown here: the diagnosis endpoint returns aggregates only.
 */

type Stage = "questions" | "diagnosing" | "paywall";

export default function LevelCheckRoom({
  shell,
  sessionKey,
  priceNgn,
  startAtPaywall,
}: {
  shell: ExamShell;
  sessionKey: string;
  priceNgn: number;
  /** The server already recorded 10 viewed questions: resume at the paywall. */
  startAtPaywall: boolean;
}) {
  const [stage, setStage] = useState<Stage>(
    startAtPaywall ? "paywall" : "questions",
  );
  const [pos, setPos] = useState(0);
  const [answers, setAnswers] = useState<Map<number, number>>(new Map());
  const [stems, setStems] = useState<Map<number, ClientQuestion>>(new Map());
  const [diagnosis, setDiagnosis] = useState<LevelDiagnosis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [booted, setBooted] = useState(false);
  const startedAtRef = useRef<number>(0);
  const diagnosingRef = useRef(false);

  const total = shell.questionIds.length;
  const currentIndex = LEVEL_DIAGNOSTIC_ORDER[pos];

  /** Persist the diagnostic answers into the mock's in-progress session. */
  const persist = useCallback(
    (next: Map<number, number>) => {
      const full: (number | null)[] = Array.from({ length: total }, () => null);
      for (const [index, chosen] of next) full[index] = chosen;
      if (!startedAtRef.current) startedAtRef.current = Date.now();
      saveInProgress(sessionStorage, sessionKey, {
        shell,
        answers: full,
        order: Array.from({ length: total }, (_, i) => i),
        // Continue in Use of English at its first unanswered
        // question (the diagnostic answered English 1–4).
        current: 4,
        startedAt: startedAtRef.current,
        finishedSections: [],
        activeSection: 0,
      });
    },
    [sessionKey, shell, total],
  );

  const diagnose = useCallback(
    async (given: Map<number, number>) => {
      if (diagnosingRef.current) return;
      diagnosingRef.current = true;
      setStage("diagnosing");
      setError(null);
      try {
        const res = await fetch("/api/level-check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionKey,
            answers: LEVEL_DIAGNOSTIC_ORDER.map((index) => ({
              index,
              chosen: given.get(index),
            })),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          diagnosis?: LevelDiagnosis;
          error?: string;
        };
        if (!res.ok || !data.diagnosis) {
          throw new Error(data.error ?? "Your level could not be checked.");
        }
        setDiagnosis(data.diagnosis);
        setStage("paywall");
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Your level could not be checked.",
        );
        setStage("paywall");
      } finally {
        diagnosingRef.current = false;
      }
    },
    [sessionKey],
  );

  // Restore answers given before leaving (or before paying and
  // coming back unpaid): a finished check goes straight to the
  // diagnosis, an unfinished one resumes at its first
  // unanswered question. This must run in an effect:
  // sessionStorage exists only in the browser.
  /* eslint-disable react-hooks/set-state-in-effect -- client-only restore, see above */
  useEffect(() => {
    const saved = loadInProgress(sessionStorage, sessionKey);
    if (saved) {
      startedAtRef.current = saved.startedAt;
      const restored = new Map<number, number>();
      for (const index of LEVEL_DIAGNOSTIC_INDICES) {
        const chosen = saved.answers[index];
        if (chosen !== null && chosen !== undefined) restored.set(index, chosen);
      }
      if (restored.size > 0) {
        setAnswers(restored);
        if (restored.size >= LEVEL_DIAGNOSTIC_ORDER.length) {
          void diagnose(restored);
        } else if (!startAtPaywall) {
          const firstOpen = LEVEL_DIAGNOSTIC_ORDER.findIndex(
            (index) => !restored.has(index),
          );
          if (firstOpen > 0) setPos(firstOpen);
        }
      }
    }
    setBooted(true);
    // Runs once on mount: sessionStorage is browser-only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Fetch the current stem. This is the view-recording fetch:
  // opening each diagnostic question spends one of the 10 free
  // views, and the server refuses anything beyond them.
  useEffect(() => {
    if (!booted || stage !== "questions" || stems.has(currentIndex)) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/exam-questions?sessionKey=${encodeURIComponent(sessionKey)}&index=${currentIndex}`,
        );
        if (res.status === 402) {
          // The view budget is spent: this student is at the
          // paywall, whatever this browser remembers.
          if (!cancelled) setStage("paywall");
          return;
        }
        const data = (await res.json().catch(() => ({}))) as {
          question?: ClientQuestion;
        };
        if (!res.ok || !data.question) throw new Error("load");
        if (!cancelled) {
          setStems((prev) => new Map(prev).set(currentIndex, data.question!));
          setError(null);
        }
      } catch {
        if (!cancelled) {
          setError("This question could not load. Check your connection and try again.");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [booted, stage, currentIndex, sessionKey, stems]);

  if (!booted) {
    return <p className="mt-6 text-sm text-slate-600">Loading your level check…</p>;
  }

  if (stage === "diagnosing") {
    return (
      <div className="card mt-6">
        <p className="text-sm text-slate-600">Checking your level…</p>
      </div>
    );
  }

  if (stage === "paywall") {
    const weakest = diagnosis?.weakestTopic;
    return (
      <div className="card mt-6">
        <p className="eyebrow">Your JAMB level</p>
        {diagnosis ? (
          <>
            <p className="mt-2 text-3xl font-extrabold text-tg-blue-deep">
              Projected {diagnosis.projectedLow}–{diagnosis.projectedHigh}
              <span className="text-base font-bold text-slate-500"> / 400</span>
            </p>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              You answered {diagnosis.correct} of {diagnosis.total} right (
              {diagnosis.subjects
                .map(
                  (s) =>
                    `${practiceSubjectBySlug(s.subject)?.name ?? s.subject} ${s.correct}/${s.total}`,
                )
                .join(" · ")}
              ). Ten questions can only estimate a score, so this is a range —
              finish the mock to see your real score.
            </p>
            {weakest ? (
              <p className="alert alert-warn mt-4">
                Weakest topic: <strong>{weakest.topic}</strong> (
                {practiceSubjectBySlug(weakest.subject)?.name ?? weakest.subject})
                {weakest.marksAtStake !== null
                  ? ` — worth about ${weakest.marksAtStake} marks in that subject.`
                  : "."}{" "}
                Your daily drill will target topics like this.
              </p>
            ) : (
              <p className="alert alert-ok mt-4">
                No weak topic in these 10 — you answered every one right. The
                full mock will find your real level.
              </p>
            )}
          </>
        ) : (
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            You have already answered your 10 level-check questions in this
            mock. Subscribe to finish this same mock and see your real score —
            you will not start again.
          </p>
        )}
        {error && <p className="alert alert-warn mt-4">{error}</p>}
        <p className="mt-4 text-sm leading-relaxed text-slate-600">
          Your 10 answers are saved. Subscribe for {formatNaira(priceNgn)} per
          month to continue this mock from question 11, with every subject,
          answers and explanations — on any phone, with your progress kept in
          your account.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link
            href={`/subscribe?next=${encodeURIComponent("/check-your-level")}`}
            className="btn btn-primary"
          >
            Subscribe and finish this mock
          </Link>
          <Link href="/account" className="btn btn-secondary">
            Not now
          </Link>
        </div>
      </div>
    );
  }

  const stem = stems.get(currentIndex);
  const chosen = answers.get(currentIndex);
  const isLast = pos === LEVEL_DIAGNOSTIC_ORDER.length - 1;

  return (
    <div className="card mt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="eyebrow">
          Question {pos + 1} of {LEVEL_DIAGNOSTIC_ORDER.length}
        </p>
        {stem && (
          <p className="text-xs font-bold text-slate-500">
            {practiceSubjectBySlug(stem.subject)?.name ?? stem.subject} · {stem.topic}
          </p>
        )}
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
        <div
          className="h-full rounded-full bg-tg-blue"
          style={{ width: `${(answers.size / LEVEL_DIAGNOSTIC_ORDER.length) * 100}%` }}
        />
      </div>
      {!stem ? (
        <>
          <p className="mt-4 text-sm text-slate-600">
            {error ?? "Loading question…"}
          </p>
          {error && (
            <button
              type="button"
              className="btn btn-secondary btn-sm mt-3"
              onClick={() => {
                setError(null);
                setStems((prev) => new Map(prev));
              }}
            >
              Try again
            </button>
          )}
        </>
      ) : (
        <>
          <p className="mt-4 whitespace-pre-wrap text-base leading-relaxed text-slate-800">
            {stem.question}
          </p>
          <QuestionImage image={stem.image} />
          <div className="mt-4 grid gap-2">
            {stem.options.map((option, i) => (
              <button
                key={i}
                type="button"
                aria-pressed={chosen === i}
                onClick={() => {
                  const next = new Map(answers).set(currentIndex, i);
                  setAnswers(next);
                  persist(next);
                }}
                className={`rounded-xl border px-4 py-3 text-left text-sm font-semibold transition-colors ${
                  chosen === i
                    ? "border-tg-blue bg-tg-mist text-tg-blue-deep shadow-[inset_0_0_0_1px_var(--tg-blue)]"
                    : "border-slate-300 bg-white text-slate-700 hover:border-tg-blue"
                }`}
              >
                {"ABCD"[i]}. {option}
              </button>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            {pos > 0 && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setPos(pos - 1)}
              >
                Back
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={chosen === undefined}
              onClick={() => {
                if (isLast) {
                  if (answers.size >= LEVEL_DIAGNOSTIC_ORDER.length) {
                    void diagnose(answers);
                  }
                } else {
                  setPos(pos + 1);
                }
              }}
            >
              {isLast ? "See my level" : "Next question"}
            </button>
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Answer all 10 to see your projected score and your weakest topic.
            Your answers are saved as you go.
          </p>
        </>
      )}
    </div>
  );
}

/**
 * Continue the level mock after subscribing: the same pinned
 * mock, the 10 diagnostic answers already in place, in the
 * ordinary exam room. The 2-hour timer starts at this first
 * continuation — the diagnostic and the payment round-trip must
 * not eat the mock — and a marker makes sure a refresh never
 * resets it again.
 */
export function ContinueLevelMock({
  shell,
  sessionKey,
  priceNgn,
}: {
  shell: ExamShell;
  sessionKey: string;
  priceNgn: number;
}) {
  const [ready, setReady] = useState(false);

  /* eslint-disable react-hooks/set-state-in-effect -- client-only storage seed before the room mounts */
  useEffect(() => {
    const markerKey = `tg-level-continued:${sessionKey}`;
    try {
      if (!sessionStorage.getItem(markerKey)) {
        const saved = loadInProgress(sessionStorage, sessionKey);
        const total = shell.questionIds.length;
        saveInProgress(sessionStorage, sessionKey, {
          shell,
          answers:
            saved && saved.answers.length === total
              ? saved.answers
              : Array.from({ length: total }, () => null),
          order: Array.from({ length: total }, (_, i) => i),
          current: saved?.current ?? 4,
          startedAt: Date.now(),
          finishedSections: saved?.finishedSections ?? [],
          activeSection: saved?.activeSection ?? 0,
        });
        sessionStorage.setItem(markerKey, "1");
      }
    } catch {
      // Storage unavailable: the exam room still runs the mock.
    }
    setReady(true);
    // Runs once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  if (!ready) {
    return <p className="mt-6 text-sm text-slate-600">Loading your mock…</p>;
  }
  return (
    <ExamRoom
      shell={shell}
      shuffle={false}
      autoSubmitOnLeave
      persist
      subscribed
      sessionKey={sessionKey}
      priceNgn={priceNgn}
    />
  );
}
