"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import QuestionImage from "./QuestionImage";
import { createSubmitOnce, formatDuration } from "@/lib/jamb";
import { setExamActive } from "@/lib/examLock";
import type { WaecClientQuestion, WaecReviewItem } from "@/lib/waec";

/**
 * The WAEC exam room: one past paper, taken whole, shuffled.
 *
 * The student always takes the WHOLE paper as it is — every
 * usable question in it. There is no number-of-questions
 * choice anywhere in this room: no picker, no count, no "how
 * many". Before the test starts the student chose Timed or
 * Untimed (see src/app/waec/[subject]/[year]/page.tsx), and
 * that choice is fixed for the test: a timed test counts down
 * from the deadline the server pinned when the test started
 * and submits itself at zero; an untimed test has no timer and
 * never auto-submits.
 *
 * Unlike the first version of this room, it does NOT hold the
 * whole paper at once: the page sends only the pinned test's
 * question ids, in shuffled order — no stems. Each stem is
 * fetched one at a time from GET /api/waec/questions, by its
 * index into the pinned test, only when the student opens that
 * question (see the display fetch below). While the student
 * reads one question, the NEXT question's stem is prefetched
 * in the background (see the prefetch effect), so moving on
 * never waits on the network — one question only, and a
 * prefetched stem never counts as a view: the view is recorded
 * by the display fetch when the student opens it. Nothing in
 * this room ever reads a correct answer — there is none to
 * read: the stems arrive without answers (see
 * toWaecClientQuestions), and the score is computed server-side.
 *
 * The trial, as the room sees it: a student without an active
 * subscription may open 10 distinct questions in this test.
 * Opening an 11th is refused by the server with a 402, and the
 * room shows the subscribe prompt for that question instead of
 * a load error; going back to a question already opened loads
 * it as normal. The timer does not override the budget: a
 * non-subscriber still hits the paywall at question 11 even if
 * time remains, and a timed test that runs out while the student
 * is at the paywall submits the answers they have.
 *
 * The correct answers and worked solutions never reach this
 * component: they come back from POST /api/waec/attempts only
 * after the student submits. A 0-answer test is never
 * submitted and never shown a review — the submit button says
 * so, and a timed test that runs out with nothing answered
 * shows the time-up panel instead of a result. The student's
 * own picks ARE saved as they answer, together with the
 * question they are on (see saveAnswersRequest below): the
 * score and review still live in this run only, so the
 * student's JAMB history is never mixed with WAEC results.
 * There is no price or subscription mention in the room —
 * except the subscribe prompts, which have to say where to
 * subscribe.
 */

/**
 * Fetch one question's stem from the pinned test — the same
 * client-safe payload the display fetch has always used: stem,
 * options and image, never the answer or the explanation.
 *
 * `prefetch` asks the endpoint not to record the view (see
 * prefetch=1 on GET /api/waec/questions): a prefetched stem is
 * held until the student opens it, and the view is recorded by
 * the display fetch then. Returns null when the free view
 * budget refuses the question (402 with needsSubscription) —
 * the caller shows the subscribe prompt instead of a load
 * error, for a display fetch, and ignores it for a prefetch
 * (the display fetch refuses again when the student gets
 * there). `signal` lets a stale prefetch be aborted when the
 * student moves on before it lands.
 */
async function fetchQuestionStem(
  sessionKey: string,
  index: number,
  prefetch: boolean,
  signal?: AbortSignal,
): Promise<WaecClientQuestion | null> {
  const url =
    `/api/waec/questions?sessionKey=${encodeURIComponent(sessionKey)}` +
    `&index=${index}${prefetch ? "&prefetch=1" : ""}`;
  const res = await fetch(url, signal ? { signal } : undefined);
  if (res.status === 402) {
    const data = (await res.json().catch(() => ({}))) as {
      needsSubscription?: unknown;
    };
    if (data.needsSubscription === true) return null;
    throw new Error(`Question ${res.status}`);
  }
  if (!res.ok) throw new Error(`Question ${res.status}`);
  const data = (await res.json()) as { question?: WaecClientQuestion };
  if (!data.question || typeof data.question !== "object") {
    throw new Error("Bad question");
  }
  return data.question;
}

type Stage = "answering" | "submitting" | "result" | "timeUp";

/** How long after a pick the room waits before saving the
 * picks: a burst of picks saves once, and a student answering
 * steadily saves at most once per question. */
const WAEC_ANSWERS_SAVE_DEBOUNCE_MS = 500;

/**
 * Save the student's picked answers so far to the pin — the
 * full [{id, chosen}] list in pinned order, exactly as the
 * submit sends it — together with the display index they are
 * on, so a refresh resumes the position as well as the picks.
 * Saving is best-effort and never blocks answering or
 * navigation: a failed save is silent and retried on the next
 * pick, on pagehide, or at submit (and the submit itself
 * carries the answers). It records nothing about views and
 * serves no stem — restoring answers can never show a
 * question the student has not opened.
 */
async function saveAnswersRequest(
  sessionKey: string,
  questionIds: string[],
  snapshot: (string | null)[],
  current: number,
  signal?: AbortSignal,
  keepalive = false,
): Promise<void> {
  try {
    await fetch("/api/waec/answers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionKey,
        answers: questionIds.map((id, i) => ({ id, chosen: snapshot[i] })),
        current,
      }),
      ...(signal ? { signal } : {}),
      ...(keepalive ? { keepalive: true } : {}),
    });
  } catch {
    // Silent: the next pick retries, pagehide retries, and the
    // submit carries the answers anyway.
  }
}

export default function WaecExamRoom({
  title,
  subject,
  year,
  sessionKey,
  questionIds,
  timed,
  deadlineMs,
  durationMin,
  initialAnswers,
  initialCurrent,
}: {
  title: string;
  subject: string;
  year: number;
  sessionKey: string;
  /** The pinned test's question ids, in the shuffled order this
   * student was given — the whole paper, always. */
  questionIds: string[];
  /** Timed or untimed, chosen before the test started. */
  timed: boolean;
  /** When a timed test ends, as epoch milliseconds — the
   * deadline the server pinned when the test started. Null
   * for an untimed test. */
  deadlineMs: number | null;
  /** The paper's timed-test length in minutes. */
  durationMin: number;
  /** The student's picked answers so far, in pinned order,
   * restored from the pin when the test resumes — a refresh
   * carries on where the student left off instead of starting
   * empty. Omitted (or the wrong length) means all unanswered. */
  initialAnswers?: (string | null)[];
  /** The display index the student was on when the test was
   * last saved, restored from the pin when the test resumes —
   * a refresh returns to the question they left, not to
   * question 1. Omitted (or outside the paper) means 0. A
   * restored position on a paywalled question shows the
   * subscribe prompt there, exactly as if the student had
   * navigated to it. */
  initialCurrent?: number;
}) {
  const total = questionIds.length;
  // The question the student was on — restored from the pin
  // when the test resumes. currentRef mirrors it for the
  // saves, which fire from timeouts and pagehide and so cannot
  // read the render's value: every navigation updates both.
  const restoredCurrent =
    typeof initialCurrent === "number" &&
    Number.isInteger(initialCurrent) &&
    initialCurrent >= 0 &&
    initialCurrent < total
      ? initialCurrent
      : 0;
  const [current, setCurrent] = useState(restoredCurrent);
  const currentRef = useRef<number>(restoredCurrent);
  // The student's picks so far — restored from the pin when
  // the test resumes, all unanswered otherwise. answersRef
  // always holds the latest picks for the save and the submit,
  // so neither ever reads a stale render.
  const restoredAnswers =
    initialAnswers && initialAnswers.length === questionIds.length
      ? [...initialAnswers]
      : questionIds.map(() => null);
  const [answers, setAnswers] = useState<(string | null)[]>(restoredAnswers);
  const answersRef = useRef<(string | null)[]>([...restoredAnswers]);
  // A save scheduled by the debounce, and the save in flight
  // right now: scheduling a newer save aborts the older one,
  // so an older save can never land after a newer one and
  // overwrite it with stale picks.
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveControllerRef = useRef<AbortController | null>(null);

  function scheduleSave(): void {
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => {
      saveTimeoutRef.current = null;
      saveControllerRef.current?.abort();
      const controller = new AbortController();
      saveControllerRef.current = controller;
      void saveAnswersRequest(
        sessionKey,
        questionIds,
        answersRef.current,
        currentRef.current,
        controller.signal,
      );
    }, WAEC_ANSWERS_SAVE_DEBOUNCE_MS);
  }

  // Best-effort save when the page goes away — a refresh, a
  // closed tab, the browser being killed. The keepalive fetch
  // outlives the page just long enough to land.
  useEffect(() => {
    const onPageHide = () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }
      saveControllerRef.current?.abort();
      void saveAnswersRequest(
        sessionKey,
        questionIds,
        answersRef.current,
        currentRef.current,
        undefined,
        true,
      );
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }
    };
  }, [sessionKey, questionIds]);

  // The stems fetched so far, by display index — the display
  // fetch fills the one on screen, the prefetch fills the next.
  const [loaded, setLoaded] = useState<Map<number, WaecClientQuestion>>(new Map());
  const [stage, setStage] = useState<Stage>("answering");
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [result, setResult] = useState<{
    correct: number;
    total: number;
    percent: number;
    review: WaecReviewItem[];
    limitedToFree?: boolean;
  } | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // The display index whose stem the server refused because the
  // free view budget is spent — 10 distinct questions opened in
  // this test, and this is an 11th. The room shows the subscribe
  // prompt for that question instead of a load error; going back
  // to a question already opened loads it as normal, so the
  // number stays tied to the refused question, not to the room.
  const [viewPaywalledFor, setViewPaywalledFor] = useState<number | null>(null);
  // Indices whose view the server has already recorded for this
  // test — a display fetch records the view, so an index lands
  // here only once its display fetch has served its stem. The
  // display fetch below fires for a question even when its stem
  // is already on screen from the prefetch: the prefetch never
  // records a view, so without this the room would show every
  // later question from the prefetched cache and never record a
  // view past the first one — the 11th-question paywall would
  // never fire (see the recording branch below). Same pattern
  // as the JAMB room's recordedRef (PR #62).
  const recordedRef = useRef<Set<number>>(new Set());
  // Indices with a view-recording fetch in flight right now, so
  // the display effect never fires two recordings for one
  // question at once.
  const recordingRef = useRef<Set<number>>(new Set());
  // Bumped by the retry button so the fetch effect runs again
  // for the same question.
  const [fetchAttempt, setFetchAttempt] = useState(0);
  // The one prefetch in flight, if any — its index and its
  // abort controller, so a prefetch for a question that is no
  // longer next is stopped instead of landing late.
  const prefetchRef = useRef<{ index: number; controller: AbortController } | null>(null);
  // Seconds left on a timed test, from the pinned deadline.
  const [secondsLeft, setSecondsLeft] = useState<number>(() =>
    timed && deadlineMs !== null
      ? Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000))
      : 0,
  );
  // One submit slot per attempt, shared by the manual submit
  // and the timer submit, so a test is never submitted twice —
  // not even when the student taps Submit in the same instant
  // the timer runs out.
  const submitterRef = useRef(createSubmitOnce());

  // While the test is on, the top and bottom links are gone —
  // not rendered at all — until the student submits. The room
  // marks the document with the exam-active flag (see examLock),
  // and the site header and footer navigation watch it: the
  // header shows only a "WAEC test in progress" note and the
  // footer navigation renders nothing. The flag clears when the
  // test ends — the result screen or the time-up screen — or
  // when this room unmounts, so navigation always comes back;
  // a failed submit returns the room to answering, which sets
  // the flag again. The paywall is still inside the answering
  // stage, so the links stay gone there too: the subscribe
  // prompt inside this room is the way out, and it never
  // submits. Only this room sets the "waec" flag, so no other
  // page — the /waec picker, the JAMB rooms, anything else —
  // is affected.
  useEffect(() => {
    setExamActive(stage === "answering" || stage === "submitting" ? "waec" : null);
    return () => setExamActive(null);
  }, [stage]);

  const answeredCount = answers.filter((a) => a !== null).length;
  const question = loaded.get(current);

  // The display fetch: the stem of the question on screen, one
  // at a time, from the pinned test. A 402 means the free view
  // budget is spent for this question — show the subscribe
  // prompt instead of a load error. Any other failure can be
  // retried; nothing else about the attempt is lost.
  //
  // A stem that arrived by prefetch is already on screen, so
  // the student sees it at once — but its view has not been
  // recorded yet (a prefetch never counts as a view). Opening
  // it fires the same fetch again, in the background, to
  // record the view: the stem stays on screen whatever that
  // fetch does, and a failed recording is retried when the
  // student comes back to the question. If the recording is
  // refused with a 402 — the budget was spent on other
  // questions after the prefetch landed — the cached stem is
  // dropped and the subscribe prompt shows instead of it: a
  // free user never sees an 11th stem. Without this branch the
  // room showed every question after the first from the
  // prefetched cache and the view budget never advanced, so
  // the paywall never fired.
  useEffect(() => {
    if (stage !== "answering") return;
    if (viewPaywalledFor === current) return;
    // Already on screen with its view recorded: nothing to fetch.
    if (loaded.has(current) && recordedRef.current.has(current)) return;
    let cancelled = false;
    if (loaded.has(current)) {
      // Prefetched stem on screen: show it at once and record
      // the view in the background.
      if (recordingRef.current.has(current)) return;
      recordingRef.current.add(current);
      setLoadError(null);
      fetchQuestionStem(sessionKey, current, false)
        .then((q) => {
          recordingRef.current.delete(current);
          if (q === null) {
            // 402: the budget verdict must not be lost even if
            // a prefetch landed while this fetch was in flight
            // — its setLoaded runs this effect's cleanup, which
            // would otherwise discard the refusal and leave the
            // prefetched stem on screen. The paywall is tied to
            // the question's index, not to the question on
            // screen right now, so setting it here is safe even
            // when the student has already moved on.
            setLoaded((prev) => {
              if (!prev.has(current)) return prev;
              const next = new Map(prev);
              next.delete(current);
              return next;
            });
            setViewPaywalledFor(current);
            return;
          }
          if (cancelled) return;
          recordedRef.current.add(current);
          setLoaded((prev) => {
            if (prev.has(current)) return prev;
            const next = new Map(prev);
            next.set(current, q);
            return next;
          });
        })
        .catch(() => {
          recordingRef.current.delete(current);
          // Silent: the prefetched stem is on screen, and the
          // recording is retried when the student comes back
          // to this question.
        });
      return () => {
        cancelled = true;
      };
    }
    // Not loaded: fetch it as before — the question appears
    // only when its stem arrives, and a failure shows the retry
    // card.
    setLoadError(null);
    fetchQuestionStem(sessionKey, current, false)
      .then((q) => {
        if (q === null) {
          // 402: the budget verdict must not be lost even if a
          // prefetch landed while this fetch was in flight (see
          // the recording branch above) — the paywall is tied
          // to the question's index, so setting it here is safe
          // even when the student has already moved on.
          setViewPaywalledFor(current);
          return;
        }
        if (cancelled) return;
        recordedRef.current.add(current);
        setLoaded((prev) => {
          if (prev.has(current)) return prev;
          const next = new Map(prev);
          next.set(current, q);
          return next;
        });
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError("This question could not be loaded. Check your connection and try again.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [current, sessionKey, fetchAttempt, loaded, stage, viewPaywalledFor]);

  // Prefetch the next question's stem while the student reads
  // this one, so moving on never waits on the network. One
  // question only — the next in the test, never past its end —
  // and never a question already opened: a stem already in
  // `loaded` is shown from there. The prefetch never records a
  // view and never shows an error: a failed prefetch just means
  // the next question is fetched when the student gets to it,
  // exactly as before, and a 402 means the display fetch will
  // show the subscribe prompt then. A prefetch for a question
  // that is no longer next is aborted, so a slow connection is
  // never spent on a stem the student moved past.
  useEffect(() => {
    if (stage !== "answering") return;
    if (current >= total - 1) return;
    const nextIndex = current + 1;
    // The target changed: stop a prefetch for a question that
    // is no longer next.
    if (prefetchRef.current && prefetchRef.current.index !== nextIndex) {
      prefetchRef.current.controller.abort();
      prefetchRef.current = null;
    }
    if (loaded.has(nextIndex)) return;
    // Already prefetching this exact question: leave it alone.
    if (prefetchRef.current?.index === nextIndex) return;
    const controller = new AbortController();
    prefetchRef.current = { index: nextIndex, controller };
    fetchQuestionStem(sessionKey, nextIndex, true, controller.signal)
      .then((q) => {
        if (prefetchRef.current?.index === nextIndex) prefetchRef.current = null;
        if (q === null) return;
        setLoaded((prev) => {
          if (prev.has(nextIndex)) return prev;
          const next = new Map(prev);
          next.set(nextIndex, q);
          return next;
        });
      })
      .catch(() => {
        if (prefetchRef.current?.index === nextIndex) prefetchRef.current = null;
        // Silent: the next question is fetched on display.
      });
  }, [current, loaded, sessionKey, stage, total]);

  function choose(letter: string) {
    if (stage !== "answering") return;
    const next = answersRef.current.map((a, i) => (i === current ? letter : a));
    answersRef.current = next;
    setAnswers(next);
    scheduleSave();
  }

  async function submitNow() {
    setConfirmSubmit(false);
    setStage("submitting");
    setSubmitError(null);
    // Best-effort save of the picks before marking — not
    // awaited: the submit itself carries the answers, and a
    // failed save must never block the result.
    void saveAnswersRequest(sessionKey, questionIds, answersRef.current, currentRef.current);
    try {
      const res = await fetch("/api/waec/attempts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject,
          year,
          answers: questionIds.map((id, i) => ({ id, chosen: answersRef.current[i] })),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        result?: { correct: number; total: number; percent: number };
        review?: WaecReviewItem[];
        limitedToFree?: boolean;
      };
      if (!res.ok || !data.ok || !data.result || !data.review) {
        setSubmitError(data.error ?? "Your answers could not be marked. Try again.");
        setStage("answering");
        return;
      }
      setResult({ ...data.result, review: data.review, limitedToFree: data.limitedToFree });
      setStage("result");
    } catch {
      setSubmitError("Your answers could not be marked. Check your connection and try again.");
      setStage("answering");
    }
  }

  async function submit() {
    // A 0-answer test is never submitted and never shown a
    // review: the student is told to answer something first.
    if (answeredCount === 0) {
      setSubmitError("Answer at least one question before submitting.");
      return;
    }
    if (!confirmSubmit) {
      setConfirmSubmit(true);
      return;
    }
    if (!submitterRef.current.tryClaim()) return;
    await submitNow();
  }

  // The countdown for a timed test — the same pattern as the
  // JAMB mock: a fixed deadline pinned by the server, so a slow
  // tab or a refresh cannot stretch the time. The tick runs at
  // once as well as every second, so a test resumed after its
  // deadline ends immediately instead of showing a dead minute.
  // At zero the test submits itself with the answers given so
  // far — unless nothing was answered, in which case there is
  // nothing to mark: the time-up panel is shown instead, and no
  // review is ever produced. The timer never overrides the view
  // budget: a non-subscriber at the paywall still submits only
  // the 10 questions they opened.
  useEffect(() => {
    if (!timed || deadlineMs === null || stage !== "answering") return;
    const tick = () => {
      const left = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left <= 0) {
        if (answersRef.current.some((a) => a !== null)) {
          if (submitterRef.current.tryClaim()) void submitNow();
        } else {
          setStage("timeUp");
        }
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timed, deadlineMs, stage]);

  function goTo(index: number) {
    setConfirmSubmit(false);
    const next = Math.max(0, Math.min(total - 1, index));
    currentRef.current = next;
    setCurrent(next);
    // Moving counts as progress too: the position is saved
    // with the picks, so a refresh returns to this question
    // even when nothing was answered on it.
    scheduleSave();
  }

  if (stage === "timeUp") {
    return (
      <div>
        <div className="card">
          <p className="eyebrow">Time is up</p>
          <h2 className="section-title mt-1">{title}</h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            The time ran out before you answered any question, so nothing was marked and there
            is no result to review.
          </p>
        </div>
        <p className="mt-6 text-center text-sm">
          <Link href="/waec" className="font-bold text-tg-blue underline">
            Choose another paper
          </Link>
        </p>
      </div>
    );
  }

  if (stage === "result" && result) {
    return (
      <div>
        <div className="card">
          <p className="eyebrow">Your result</p>
          <h2 className="section-title mt-1">{title}</h2>
          <p className="mt-3 text-2xl font-extrabold text-tg-blue-deep">
            {result.correct} out of {result.total} correct ({result.percent}%)
          </p>
          <p className="mt-2 text-sm text-slate-600">
            Review every question below, with the worked solution for each one.
          </p>
          {result.limitedToFree && (
            <p className="alert alert-info mt-4">
              This is your score for the first 10 questions.{" "}
              <Link
                href={`/subscribe?next=${encodeURIComponent(`/waec/${subject}/${year}`)}`}
                className="font-bold text-tg-blue underline"
              >
                Subscribe for full usage
              </Link>{" "}
              to take the whole paper.
            </p>
          )}
        </div>
        <div className="mt-6 space-y-4">
          {result.review.map((item) => (
            <div key={item.id} className="card">
              <p className="text-sm font-bold text-tg-blue-deep">
                Question {item.number}
                {item.topic ? ` · ${item.topic}` : ""}
              </p>
              <p className="mt-2 text-sm leading-relaxed">{item.stem}</p>
              <QuestionImage image={item.image} />
              <ul className="mt-3 space-y-2">
                {item.options.map((option) => {
                  const isCorrect = option.letter === item.correct;
                  const isChosen = option.letter === item.chosen;
                  return (
                    <li
                      key={option.letter}
                      className={`rounded-lg border px-3 py-2 text-sm ${
                        isCorrect
                          ? "border-green-600 bg-green-50 font-bold text-green-900"
                          : isChosen
                            ? "border-red-600 bg-red-50 font-bold text-red-900"
                            : "border-slate-200 text-slate-700"
                      }`}
                    >
                      <span className="font-bold">{option.letter}.</span> {option.text}
                      {isCorrect ? " — Correct answer" : ""}
                      {isChosen && !isCorrect ? " — Your answer" : ""}
                    </li>
                  );
                })}
              </ul>
              {item.chosen === null && (
                <p className="mt-2 text-sm text-slate-500">You did not answer this question.</p>
              )}
              {item.solution.trim() !== "" && (
                <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                    Worked solution
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-slate-700">{item.solution}</p>
                </div>
              )}
            </div>
          ))}
        </div>
        <p className="mt-6 text-center text-sm">
          <Link href="/waec" className="font-bold text-tg-blue underline">
            Choose another paper
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div>
      <p className="alert alert-info">
        {title} — {total} questions, {timed ? `timed — ${durationMin} minutes` : "untimed"}. Your
        answers are marked when you submit, with a worked solution for each question.
      </p>

      {timed && deadlineMs !== null && (
        <p className="alert mt-4 flex items-baseline justify-between gap-2">
          <span className="font-bold text-tg-blue-deep">Time left</span>
          <span
            className={`font-mono text-2xl font-extrabold tabular-nums ${secondsLeft < 60 ? "text-red-600" : "text-tg-blue-deep"}`}
          >
            {formatDuration(secondsLeft)}
          </span>
        </p>
      )}

      {submitError && (
        <p className="alert alert-warn mt-4">{submitError}</p>
      )}

      {viewPaywalledFor === current ? (
        <div className="card mt-4">
          <p className="eyebrow">Full usage</p>
          <h2 className="section-title mt-1">You have viewed your 10 free questions</h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            You have viewed your 10 free questions for this test. Subscribe for full usage to
            see more.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link
              href={`/subscribe?next=${encodeURIComponent(`/waec/${subject}/${year}`)}`}
              className="btn btn-primary"
            >
              Subscribe for full usage
            </Link>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => goTo(Math.max(0, current - 1))}
            >
              Go back to your questions
            </button>
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Already subscribed?{" "}
            <button
              type="button"
              className="font-bold text-tg-blue underline"
              onClick={() => {
                setViewPaywalledFor(null);
                setFetchAttempt((n) => n + 1);
              }}
            >
              Try this question again
            </button>
          </p>
        </div>
      ) : loadError ? (
        <div className="card mt-4">
          <p className="text-sm text-slate-600">{loadError}</p>
          <button
            type="button"
            className="btn btn-primary btn-sm mt-4"
            onClick={() => {
              setLoadError(null);
              setFetchAttempt((n) => n + 1);
            }}
          >
            Try again
          </button>
        </div>
      ) : !question ? (
        <div className="card mt-4">
          <p className="text-sm text-slate-600">Loading question…</p>
        </div>
      ) : (
        <div className="card mt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-bold text-tg-blue-deep">
              Question {current + 1} of {total}
              {question.topic ? ` · ${question.topic}` : ""}
            </p>
            <p className="text-sm text-slate-600">
              {answeredCount} of {total} answered
            </p>
          </div>

          <p className="mt-3 text-base leading-relaxed">{question.stem}</p>
          <QuestionImage image={question.image} />

          <div className="mt-4 space-y-2">
            {question.options.map((option) => {
              const selected = answers[current] === option.letter;
              return (
                <button
                  key={option.letter}
                  type="button"
                  onClick={() => choose(option.letter)}
                  aria-pressed={selected}
                  className={`block w-full rounded-lg border px-4 py-3 text-left text-sm ${
                    selected
                      ? "border-tg-blue bg-sky-50 font-bold text-tg-blue-deep"
                      : "border-slate-300 bg-white text-slate-800 hover:border-tg-blue"
                  }`}
                >
                  <span className="font-bold">{option.letter}.</span> {option.text}
                </button>
              );
            })}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={current === 0}
              onClick={() => goTo(current - 1)}
            >
              ← Previous
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={current === total - 1}
              onClick={() => goTo(current + 1)}
            >
              Next →
            </button>
          </div>
        </div>
      )}

      <div className="card mt-4">
        <p className="text-sm font-bold text-tg-blue-deep">Jump to a question</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {questionIds.map((id, i) => (
            <button
              key={id}
              type="button"
              onClick={() => goTo(i)}
              aria-label={`Question ${i + 1}`}
              aria-current={i === current}
              className={`h-9 w-9 rounded-lg border text-sm font-bold ${
                i === current
                  ? "border-tg-blue bg-tg-blue text-white"
                  : answers[i] !== null
                    ? "border-tg-blue bg-sky-50 text-tg-blue-deep"
                    : "border-slate-300 bg-white text-slate-700 hover:border-tg-blue"
              }`}
            >
              {i + 1}
            </button>
          ))}
        </div>
        <div className="mt-5">
          <button
            type="button"
            className="btn btn-primary"
            disabled={stage === "submitting"}
            onClick={submit}
          >
            {stage === "submitting"
              ? "Marking your answers…"
              : confirmSubmit
                ? `Tap again to submit — ${answeredCount} of ${total} answered`
                : "Submit test"}
          </button>
          {confirmSubmit && stage !== "submitting" && (
            <button
              type="button"
              className="btn btn-secondary ml-3"
              onClick={() => setConfirmSubmit(false)}
            >
              Keep answering
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
