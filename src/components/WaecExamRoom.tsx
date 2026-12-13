"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
 * Unlike the first version of this room, it does NOT hold
 * the whole paper at once: the page sends only the pinned test's
 * question ids, in shuffled order — no stems. Stems are
 * fetched from GET /api/waec/questions, by their indices into
 * the pinned test, in RUNS — the question being opened and
 * the next ones in the paper (see QUESTION_RUN_SIZE) — and
 * kept, so moving through a run never waits on the network.
 * Before the student reaches the end of the cached run, the
 * next run is fetched in the background, and every stem fetch
 * retries a dropped request automatically before any error
 * card shows: on a slow connection the room rides out the
 * bad patch instead of stranding the student on a load error.
 * A run never counts as a view: the view is recorded by the
 * display fetch when the student opens that question, exactly
 * as the one-question prefetch before it. Nothing in this
 * room ever reads a correct answer — there is none to read:
 * the stems arrive without answers (see
 * toWaecClientQuestions), and the score is computed
 * server-side.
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
 * At the top of the room sits the jump-to-question
 * navigator, as in Practice by Subject: every question in
 * the paper as a numbered button, with a Hide/Show toggle,
 * the current question marked, answered questions shaded,
 * and a legend. Tapping a number jumps to that question —
 * through the same display fetch as Previous/Next, so the
 * view budget and the question-11 paywall apply exactly as
 * they do to any other navigation: the navigator shows
 * numbers only, never a stem.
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
 * This is the view-recording fetch: opening a question whose
 * stem arrived by run fetch (below) fires this in the
 * background to record the view. Returns null when the free
 * view budget refuses the question (402 with
 * needsSubscription) — the caller shows the subscribe prompt
 * instead of a load error.
 */
/**
 * A question fetch the server answered with an error status.
 * The status is carried on the error so the retry can tell a
 * refusal (a 4xx — never worth retrying) from a server
 * failure (a 5xx — worth another try on a slow connection).
 */
class QuestionFetchError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`Question ${status}`);
    this.name = "QuestionFetchError";
    this.status = status;
  }
}

async function fetchQuestionStem(
  sessionKey: string,
  index: number,
): Promise<WaecClientQuestion | null> {
  const url =
    `/api/waec/questions?sessionKey=${encodeURIComponent(sessionKey)}` +
    `&index=${index}`;
  const res = await fetch(url);
  if (res.status === 402) {
    const data = (await res.json().catch(() => ({}))) as {
      needsSubscription?: unknown;
    };
    if (data.needsSubscription === true) return null;
    throw new QuestionFetchError(res.status);
  }
  if (!res.ok) throw new QuestionFetchError(res.status);
  const data = (await res.json()) as { question?: WaecClientQuestion };
  if (!data.question || typeof data.question !== "object") {
    throw new Error("Bad question");
  }
  return data.question;
}

/**
 * How many stems one run fetch asks for. A run covers the
 * question being opened and the next ones in the paper, so
 * moving through them never waits on the network: a
 * 50-question paper is about five run fetches instead of 50
 * single ones, and a flaky connection only has to work at the
 * run boundaries. Ten matches the free view budget, so a free
 * user's first run is their whole free allowance in one
 * request — and the server withholds anything past the
 * budget, so a run never carries an 11th stem.
 */
const QUESTION_RUN_SIZE = 10;

/**
 * How few cached questions ahead of the student triggers the
 * background fetch of the next run: once fewer than this many
 * consecutive questions ahead are already on the phone, the
 * next run is fetched while the student reads, so crossing
 * the run boundary is instant too. Half a run gives the fetch
 * several questions of reading time to land on a slow
 * connection, and the gap between trigger and boundary is
 * what stops the background fetch firing again on every step.
 */
const QUESTION_RUN_AHEAD_MIN = 5;

/** A run of stems fetched in one request: the stems the budget allowed, by display index, and the indices it refused. */
interface QuestionRun {
  stems: Map<number, WaecClientQuestion>;
  refused: Set<number>;
}

/**
 * Fetch a run of stems in one request — the question being
 * opened and the next ones in the paper (see
 * QUESTION_RUN_SIZE), so moving through the run never waits
 * on the network. A run fetch records NO views, exactly like
 * the prefetch it generalises: the budget counts questions
 * actually opened, so the server only checks which of the
 * run's stems the student may be sent, in request order, and
 * withholds the rest as refused entries with no stem at all.
 * Each stem's view is recorded by the display fetch when the
 * student opens that question. `signal` lets a stale
 * background run be aborted when the student moves past it.
 *
 * Every requested index must be answered for — a stem or a
 * refusal — or the response is treated as broken: the room
 * must never have to guess whether a missing stem was
 * withheld by the budget or lost on the wire.
 */
async function fetchQuestionRun(
  sessionKey: string,
  indices: number[],
  signal?: AbortSignal,
): Promise<QuestionRun> {
  const url =
    `/api/waec/questions?sessionKey=${encodeURIComponent(sessionKey)}` +
    `&indices=${indices.join(",")}`;
  const res = await fetch(url, signal ? { signal } : undefined);
  if (!res.ok) throw new QuestionFetchError(res.status);
  const data = (await res.json()) as {
    questions?: { index?: unknown; question?: WaecClientQuestion; refused?: unknown }[];
  };
  if (!Array.isArray(data.questions)) throw new Error("Bad question run");
  const stems = new Map<number, WaecClientQuestion>();
  const refused = new Set<number>();
  for (const entry of data.questions) {
    if (!entry || typeof entry.index !== "number") {
      throw new Error("Bad question run");
    }
    if (entry.refused === true) {
      refused.add(entry.index);
    } else if (entry.question && typeof entry.question === "object") {
      stems.set(entry.index, entry.question);
    } else {
      throw new Error("Bad question run");
    }
  }
  for (const index of indices) {
    if (!stems.has(index) && !refused.has(index)) {
      throw new Error("Bad question run");
    }
  }
  return { stems, refused };
}

/**
 * The display indices of one run: the positions from
 * `fromPosition` up to a run's length, never past the end of
 * the paper — a WAEC paper is one subject paper, so there is
 * no section boundary to stop at — leaving out stems already
 * on the phone and indices the budget already refused.
 * Request order is display order, so the question being
 * opened claims the remaining budget first.
 */
function runIndicesFrom(
  fromPosition: number,
  total: number,
  loaded: Map<number, WaecClientQuestion>,
  refused: Set<number>,
): number[] {
  const indices: number[] = [];
  const end = Math.min(fromPosition + QUESTION_RUN_SIZE, total);
  for (let pos = fromPosition; pos < end; pos += 1) {
    if (loaded.has(pos) || refused.has(pos)) continue;
    indices.push(pos);
  }
  return indices;
}

/**
 * How long a stem fetch waits before each automatic retry:
 * three retries after the first attempt, a second, then two,
 * then four apart. On a very slow connection a single
 * dropped request used to land the student on the load-error
 * card at once; riding out a few seconds of bad network
 * first covers most of those, and the card — with its manual
 * retry — is still there when every attempt has failed.
 */
const QUESTION_FETCH_RETRY_DELAYS_MS = [1000, 2000, 4000];

/**
 * Fetch stems, retrying transient failures automatically.
 * Every stem fetch retries this way — the run fetch that
 * opens a question and the background run fetch alike — so a
 * slow connection is ridden out before any error card shows.
 * The background view-recording fetch for a stem already on
 * screen is the one exception: it keeps its
 * re-record-on-return behaviour.
 *
 * A refusal is never retried: any 4xx — the 402 view budget
 * above all — is the server saying no, not a connection
 * problem, and the subscribe prompt (or the error card) shows
 * at once. Network failures, 5xx responses and unreadable
 * payloads are retried after the delays above.
 *
 * `isCancelled` is the caller's own flag: once the student
 * has moved on, no further attempt is made — a retry already
 * waiting out its delay is abandoned when the delay ends, and
 * the caller ignores the failure it then sees. Retries change
 * nothing about the view accounting: a run records no views
 * however many attempts it took, and a view is still recorded
 * exactly once, when the question is opened.
 */
async function withQuestionFetchRetry<T>(
  attemptFetch: () => Promise<T>,
  isCancelled: () => boolean,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await attemptFetch();
    } catch (error) {
      const delay = QUESTION_FETCH_RETRY_DELAYS_MS[attempt];
      const refusal =
        error instanceof QuestionFetchError && error.status < 500;
      if (delay === undefined || refusal || isCancelled()) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
      if (isCancelled()) throw error;
    }
  }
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
  subscribed = false,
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
  subscribed?: boolean;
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

  // The stems fetched so far, by display index: the runs the
  // student has entered — the questions opened and the next
  // ones in each run. A stem is fetched once and kept for the
  // rest of the test, so going back to it never refetches —
  // but a run never reaches past the free view budget, so the
  // whole paper is never in here at once for a free user.
  const [loaded, setLoaded] = useState<Map<number, WaecClientQuestion>>(new Map());
  const [stage, setStage] = useState<Stage>("answering");
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  // The numbered navigator at the top of the room, as in
  // Practice by Subject — open by default; the student can
  // hide it to get it out of the way, and show it again with
  // the same toggle. That toggle is the only thing that ever
  // hides the numbers: the links-gone rule for the site
  // header and footer never touches them.
  const [navOpen, setNavOpen] = useState(true);
  // The question card, so jumping from the navigator at the
  // top of the room brings the question into view.
  const questionRef = useRef<HTMLDivElement | null>(null);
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
  const [answerPaywalled, setAnswerPaywalled] = useState(false);
  // Indices whose view the server has already recorded for
  // this test. A stem counts only once the recording fetch for
  // it has landed: a run fetch records no views, so every stem
  // it brings is unrecorded until the student opens it and the
  // recording fetch lands. The display fetch below fires for a
  // question even when its stem is already on screen from a
  // run: without this the room would show every later question
  // from the cached run and never record a view past the first
  // one — the 11th-question paywall would never fire (see the
  // recording branch below). Same pattern as the JAMB room's
  // recordedRef. A ref, not state: it never changes what
  // renders, only which fetches the effects fire.
  const recordedRef = useRef<Set<number>>(new Set());
  // Indices with a view-recording fetch in flight right now, so
  // the display effect never fires two recordings for one
  // question at once.
  const recordingRef = useRef<Set<number>>(new Set());
  // Bumped by the retry button so the fetch effect runs again
  // for the same question.
  const [fetchAttempt, setFetchAttempt] = useState(0);
  // Display indices the server withheld from a run because
  // the free view budget is spent. The budget only shrinks
  // within a visit — paying reloads the page, and the
  // paywall's "try again" clears this — so a refused index
  // stays refused: it is never asked for again, and opening
  // it shows the subscribe prompt with no fetch at all. A ref,
  // not state: it only steers which fetches the effects fire.
  const refusedRef = useRef<Set<number>>(new Set());
  // The one background run fetch in flight, if any — the
  // display position its run starts at and its abort
  // controller, so a run the student has moved past is
  // stopped instead of landing late on a slow connection.
  const backgroundRunRef = useRef<{
    fromPosition: number;
    controller: AbortController;
  } | null>(null);
  // Land a fetched run: its stems join the cache (a stem
  // already there is kept — the same question, fetched once)
  // and its refused indices are remembered, so they are never
  // asked for again. Merging is always safe, even when the
  // student has already moved on: the stems were paid for in
  // bandwidth, and displaying any of them still goes through
  // the view recording and the paywall render gate.
  const mergeRun = useCallback((run: QuestionRun) => {
    for (const index of run.refused) refusedRef.current.add(index);
    if (run.stems.size === 0) return;
    setLoaded((prev) => {
      let changed = false;
      const next = new Map(prev);
      for (const [index, question] of run.stems) {
        if (!next.has(index)) {
          next.set(index, question);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);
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

  // Fetch the stems around the question on screen, a run at a
  // time, from the pinned test. A failed fetch leaves the
  // answers alone — the run fetch retries transient failures
  // automatically before the retry card below shows, and
  // moving to another question fetches that run instead. A
  // question the free view budget refuses is NOT a failure:
  // the room shows the subscribe prompt for that question
  // instead of a load error — the question is not broken, it
  // is behind the subscription.
  //
  // A stem that arrived by run fetch is already on screen, so
  // the student sees it at once — but its view has not been
  // recorded yet (a run never counts as a view). Opening it
  // fires the single-stem fetch in the background to record
  // the view: the stem stays on screen whatever that fetch
  // does, and a failed recording is retried when the student
  // comes back to the question. If the recording is refused
  // with a 402 — the budget was spent on other questions
  // after the run landed — the cached stem is dropped and the
  // subscribe prompt shows instead of it: a free user never
  // sees an 11th stem. Without this branch the room showed
  // every question after the first from the cached run and
  // the view budget never advanced, so the paywall never
  // fired.
  useEffect(() => {
    if (stage !== "answering") return;
    if (viewPaywalledFor === current) return;
    // Already on screen with its view recorded: nothing to fetch.
    if (loaded.has(current) && recordedRef.current.has(current)) return;
    let cancelled = false;
    if (loaded.has(current)) {
      // Run-fetched stem on screen: show it at once and record
      // the view in the background.
      if (recordingRef.current.has(current)) return;
      recordingRef.current.add(current);
      setLoadError(null);
      fetchQuestionStem(sessionKey, current)
        .then((q) => {
          recordingRef.current.delete(current);
          if (q === null) {
            // 402: the budget verdict must not be lost even if
            // a run landed while this fetch was in flight —
            // its setLoaded runs this effect's cleanup, which
            // would otherwise discard the refusal and leave the
            // cached stem on screen. The paywall is tied to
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
          // Silent: the cached stem is on screen, and the
          // recording is retried when the student comes back
          // to this question.
        });
      return () => {
        cancelled = true;
      };
    }
    // The budget already refused this question in an earlier
    // run: the subscribe prompt, with no fetch at all.
    if (refusedRef.current.has(current)) {
      setViewPaywalledFor(current);
      return;
    }
    // Not loaded: fetch the run starting here — this question
    // and the next ones in the paper, in one request — so
    // moving through the run never waits on the network. A
    // transient failure (a dropped request on a slow
    // connection, a 5xx) is retried automatically a few times
    // while the loading card stays up; only when every attempt
    // has failed does the retry card show. A refusal is never
    // retried: if the run withholds this question, the
    // subscribe prompt shows at once. The run's stems are
    // merged even if the student has moved on by the time it
    // lands — they were paid for in bandwidth, and the next
    // run boundary is that much further away.
    setLoadError(null);
    // The question on screen comes first: a background run
    // still in flight gives the connection up to this fetch.
    if (backgroundRunRef.current) {
      backgroundRunRef.current.controller.abort();
      backgroundRunRef.current = null;
    }
    const indices = runIndicesFrom(current, total, loaded, refusedRef.current);
    withQuestionFetchRetry(
      () => fetchQuestionRun(sessionKey, indices),
      () => cancelled,
    )
      .then((run) => {
        mergeRun(run);
        if (cancelled) return;
        if (run.refused.has(current)) setViewPaywalledFor(current);
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError("This question could not be loaded. Check your connection and try again.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [current, sessionKey, fetchAttempt, loaded, stage, viewPaywalledFor, total, mergeRun]);

  // Fetch the next run in the background before the student
  // reaches the end of the cached one, so crossing the run
  // boundary never waits on the network either. The fetch
  // starts once fewer than QUESTION_RUN_AHEAD_MIN consecutive
  // questions ahead are already on the phone, and covers the
  // next run from the first gap — to the end of the paper,
  // never past it. Like every run fetch it records no views
  // and retries a dropped request automatically, and it never
  // shows an error: a background run that still fails just
  // means the display fetch at the boundary does the work,
  // with the retry card behind it. A run the student has
  // moved past is aborted, so a slow connection is never spent
  // on stems no longer ahead. And once the budget has refused
  // the questions ahead, there is nothing more to fetch for
  // them: the subscribe prompt is what waits there, not a stem.
  useEffect(() => {
    if (stage !== "answering") return;
    if (!question) return;
    if (viewPaywalledFor === current) return;
    // How far the cache reaches ahead without a gap, and
    // where the first gap is.
    let ahead = 0;
    let firstGap = -1;
    for (let pos = current + 1; pos < total; pos += 1) {
      if (loaded.has(pos)) {
        ahead += 1;
        continue;
      }
      firstGap = pos;
      break;
    }
    const inFlight = backgroundRunRef.current;
    // The target moved: stop a background run that no longer
    // overlaps the questions ahead of the student.
    if (
      inFlight &&
      (inFlight.fromPosition <= current || inFlight.fromPosition >= total)
    ) {
      inFlight.controller.abort();
      backgroundRunRef.current = null;
    }
    if (firstGap === -1) return;
    if (ahead >= QUESTION_RUN_AHEAD_MIN) return;
    if (refusedRef.current.has(firstGap)) return;
    // One background run at a time: the one in flight is
    // already fetching the questions ahead.
    if (backgroundRunRef.current) return;
    const indices = runIndicesFrom(firstGap, total, loaded, refusedRef.current);
    if (indices.length === 0) return;
    const controller = new AbortController();
    backgroundRunRef.current = { fromPosition: firstGap, controller };
    withQuestionFetchRetry(
      () => fetchQuestionRun(sessionKey, indices, controller.signal),
      () => controller.signal.aborted,
    )
      .then((run) => {
        if (backgroundRunRef.current?.controller === controller) {
          backgroundRunRef.current = null;
        }
        mergeRun(run);
      })
      .catch(() => {
        if (backgroundRunRef.current?.controller === controller) {
          backgroundRunRef.current = null;
        }
        // Silent: the display fetch at the boundary retries
        // with the error card behind it.
      });
  }, [current, question, loaded, sessionKey, stage, total, viewPaywalledFor, mergeRun]);

  // Leaving the room cancels a pending background retry: a
  // submit, time-up, or unmount stops the background run
  // instead of spending a slow connection on stems nobody is
  // waiting for. (The display run's retry is cancelled by its
  // own effect cleanup.)
  useEffect(() => {
    if (stage !== "answering" && backgroundRunRef.current) {
      backgroundRunRef.current.controller.abort();
      backgroundRunRef.current = null;
    }
  }, [stage]);
  useEffect(
    () => () => {
      backgroundRunRef.current?.controller.abort();
      backgroundRunRef.current = null;
    },
    [],
  );

  function choose(letter: string) {
    if (stage !== "answering") return;
    // Prompt only on trying to answer an 11th DISTINCT question.
    // Viewing/jumping is free; changing one of the 10 answers
    // stays allowed. The 11th pick is not recorded or saved.
    if (
      !subscribed &&
      answersRef.current[current] === null &&
      answersRef.current.filter((a) => a !== null).length >= 10
    ) {
      setAnswerPaywalled(true);
      return;
    }
    setAnswerPaywalled(false);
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

  function goTo(index: number, fromNavigator = false) {
    setConfirmSubmit(false);
    const next = Math.max(0, Math.min(total - 1, index));
    currentRef.current = next;
    setCurrent(next);
    // Moving counts as progress too: the position is saved
    // with the picks, so a refresh returns to this question
    // even when nothing was answered on it.
    scheduleSave();
    // Jump to a numbered question from the navigator at the
    // top of the room: bring the question into view, as
    // Practice by Subject does. "nearest" scrolls only as far
    // as needed, so on a wide screen — where the question is
    // already visible — nothing moves.
    if (fromNavigator) {
      questionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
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
              This is your score for your 10 free questions.{" "}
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
                Question {item.displayNumber} · Paper question {item.number}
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
                      {isChosen ? " — Your answer" : ""}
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

      {/* The jump-to-question navigator at the top of the
          room, as in Practice by Subject: numbered buttons
          for the whole paper, a Hide/Show toggle, the
          answered count and the legend. It stays up through
          loading and the paywall, so the student can always
          jump back to a question they have opened; jumping
          to one past the view budget shows the subscribe
          prompt below, with no stem, exactly as navigating
          there with Next does. */}
      <aside aria-label="Question navigator" className="card mt-4 p-4 sm:p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-tg-blue-deep">Jump to a question</h2>
          <button
            type="button"
            onClick={() => setNavOpen((o) => !o)}
            aria-expanded={navOpen}
            className="text-xs font-bold text-tg-blue underline"
          >
            {navOpen ? "Hide" : "Show"}
          </button>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          {answeredCount} of {total} answered
        </p>
        {navOpen && (
          <>
            <div className="mt-3 grid max-h-80 grid-cols-8 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-10">
              {questionIds.map((id, i) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => goTo(i, true)}
                  aria-label={`Question ${i + 1}`}
                  aria-current={i === current ? "true" : undefined}
                  title={`Question ${i + 1}`}
                  className={`flex h-10 items-center justify-center rounded-lg border text-sm font-bold transition-colors ${
                    i === current
                      ? "border-tg-blue bg-tg-blue text-white"
                      : answers[i] !== null
                        ? "border-tg-blue bg-tg-mist text-tg-blue-deep"
                        : "border-slate-300 bg-white text-slate-700 hover:border-tg-blue"
                  }`}
                >
                  {i + 1}
                </button>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
              <span className="flex items-center gap-1">
                <span className="inline-block h-3 w-3 rounded-sm border border-tg-blue bg-tg-blue" />
                You are here
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block h-3 w-3 rounded-sm border border-tg-blue bg-tg-mist" />
                Answered
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block h-3 w-3 rounded-sm border border-slate-300 bg-white" />
                Not answered
              </span>
            </div>
          </>
        )}
      </aside>

      {answerPaywalled && (
        <div className="card mt-4">
          <p className="eyebrow">Full usage</p>
          <h2 className="section-title mt-1">You have answered your 10 free questions</h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            You can keep viewing and jumping to any question. Subscribe for full usage to
            answer more than your 10 free questions.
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
              onClick={() => setAnswerPaywalled(false)}
            >
              Keep viewing questions
            </button>
          </div>
        </div>
      )}

      {viewPaywalledFor === current ? (
        <div ref={questionRef} className="card mt-4">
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
                // The subscription may have changed since the
                // budget refused these questions: forget the
                // refusals so the fetch checks again.
                refusedRef.current.clear();
                setViewPaywalledFor(null);
                setFetchAttempt((n) => n + 1);
              }}
            >
              Try this question again
            </button>
          </p>
        </div>
      ) : loadError ? (
        <div ref={questionRef} className="card mt-4">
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
        <div ref={questionRef} className="card mt-4">
          <p className="text-sm text-slate-600">Loading question…</p>
        </div>
      ) : (
        <div ref={questionRef} className="card mt-4">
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
        <div>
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
