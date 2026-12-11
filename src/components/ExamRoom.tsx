"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createSubmitOnce,
  formatDuration,
  isReloadNavigation,
  paywallReached,
  questionDisplayOrder,
  questionNavigator,
  shouldAutoSubmitOnLeave,
  practiceSubjectBySlug,
  type ClientExam,
  type ClientQuestion,
  type ExamResult,
  type ReviewItem,
  type ScoreSubmission,
} from "@/lib/jamb";
import type { ExamShell } from "@/lib/examDelivery";
import {
  clearInProgress,
  clearLeaveSubmitted,
  loadInProgress,
  loadLeaveSubmitted,
  markLeaveSubmitted,
  saveInProgress,
} from "@/lib/inProgress";
import { formatNaira } from "@/lib/pricing";
import { directionFor } from "@/lib/rtl";
import { setExamActive } from "@/lib/examLock";
import LabBackground from "@/components/LabBackground";
import QuestionImage from "@/components/QuestionImage";

/** sessionStorage key for the finished attempt (result + review, for the results page). */
export const RESULT_STORAGE_KEY = "tg-jamb-result";

/**
 * sessionStorage key for a submission whose score never came
 * back — the page was closed or refreshed mid-submit. The
 * results page re-scores it from here (without saving again)
 * instead of losing the attempt.
 */
export const PENDING_STORAGE_KEY = "tg-jamb-pending-submit";

/** A submission waiting to be re-scored by the results page. */
export interface PendingSubmission {
  submission: ScoreSubmission;
  /** Whether the student had an active subscription when they finished. */
  subscribed: boolean;
}

export interface StoredResult {
  result: ExamResult;
  /**
   * The review the server sent back with the score: only the
   * questions the student may review — the whole exam for a
   * subscriber, the free-trial questions for anyone else — each
   * with the student's answer, the correct answer and the
   * explanation. Questions outside the free set are not in the
   * review at all, so they cannot be copied out of it. A result
   * from before this review existed has no review: the results
   * page shows the score without one.
   */
  review?: ReviewItem[];
  /** True when the attempt was also saved to the student's account. */
  savedToAccount?: boolean;
  /** Whether the student had an active subscription when they finished. */
  subscribed?: boolean;
  /**
   * The order the student saw the questions in (order[pos] is the
   * assembled index shown at display position pos) — kept so the
   * results review numbers the questions the way the student saw
   * them, instead of the assembled order. Absent on results from
   * before this was recorded; the review then falls back to the
   * assembled order.
   */
  order?: number[] | null;
  /**
   * The session this result came from. The exam room checks it on
   * mount: a saved session for a test that already has a result
   * here is a leftover from before the submit, never a session to
   * resume. The session key names the test, never one sitting
   * of it (the mock group cycles 1..7, a practice subject keeps
   * its settings), so `startedAt` below is checked with it: a
   * result from an earlier sitting of the same test never blocks
   * the sitting in progress from resuming.
   */
  sessionKey?: string;
  /**
   * When the sitting this result came from started (ms since
   * epoch) — the same value the saved session carries, so the
   * room can tell this sitting's result from an earlier
   * sitting's. Absent on results stored before this was
   * recorded.
   */
  startedAt?: number;
}

type Stage = "ready" | "taking" | "paywall";

/**
 * Fetch one question's stem from the pinned exam — the same
 * client-safe payload the display fetch has always used: stem,
 * options and image, never the answer or the explanation.
 *
 * `prefetch` asks the endpoint not to record the view (see
 * prefetch=1 on GET /api/exam-questions): a prefetched stem is
 * held until the student opens it, and the view is recorded by
 * the display fetch then. Returns null when the free view
 * budget refuses the question (402 with needsSubscription) —
 * the caller shows the subscribe prompt instead of a load
 * error, for a display fetch, and ignores it for a prefetch
 * (the display fetch refuses again when the student gets
 * there). `signal` lets a stale prefetch be aborted when the
 * student moves on before it lands.
 */
/**
 * A question fetch the server answered with an error status.
 * The status is carried on the error so the display fetch can
 * tell a refusal (a 4xx — never worth retrying) from a server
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
  prefetch: boolean,
  signal?: AbortSignal,
): Promise<ClientQuestion | null> {
  const url =
    `/api/exam-questions?sessionKey=${encodeURIComponent(sessionKey)}` +
    `&index=${index}${prefetch ? "&prefetch=1" : ""}`;
  const res = await fetch(url, signal ? { signal } : undefined);
  if (res.status === 402) {
    const data = (await res.json().catch(() => ({}))) as {
      needsSubscription?: unknown;
    };
    if (data.needsSubscription === true) return null;
    throw new QuestionFetchError(res.status);
  }
  if (!res.ok) throw new QuestionFetchError(res.status);
  const data = (await res.json()) as { question?: ClientQuestion };
  if (!data.question || typeof data.question !== "object") {
    throw new Error("Bad question");
  }
  return data.question;
}

/**
 * How long the display fetch waits before each automatic
 * retry: three retries after the first attempt, a second,
 * then two, then four apart. On a very slow connection a
 * single dropped request used to land the student on the
 * "Could not load this question" card at once; riding out a
 * few seconds of bad network first covers most of those,
 * and the card — with its manual retry — is still there
 * when every attempt has failed.
 */
const QUESTION_FETCH_RETRY_DELAYS_MS = [1000, 2000, 4000];

/**
 * Fetch a question for display, retrying transient failures
 * automatically. Only the display fetch retries: a prefetch
 * stays silent on failure, and the background view-recording
 * fetch for a prefetched stem keeps its re-record-on-return
 * behaviour.
 *
 * A 402 is never retried — fetchQuestionStem returns null for
 * it (the view budget is spent), and null is returned to the
 * caller at once so the subscribe prompt shows immediately.
 * Any other 4xx is a refusal, not a connection problem, and
 * is not retried either. Network failures, 5xx responses and
 * unreadable payloads are retried after the delays above.
 *
 * `isCancelled` is the display effect's own flag: once the
 * student has moved to another question, no further attempt
 * is made for this one — a retry already waiting out its
 * delay is abandoned when the delay ends, and the caller
 * ignores the failure it then sees, exactly as it ignores a
 * stale fetch today. A successful attempt returns the stem
 * and the caller records the view once, as before: retries
 * change nothing about the view accounting.
 */
async function fetchQuestionStemForDisplay(
  sessionKey: string,
  index: number,
  isCancelled: () => boolean,
): Promise<ClientQuestion | null> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fetchQuestionStem(sessionKey, index, false);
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

/**
 * Whether this page load is a refresh of the same page (see
 * isReloadNavigation). The old page cannot tell a refresh from
 * a close while it unloads — both fire the leave handlers —
 * but the new page can, and that is what lets a refresh resume
 * the test where the student left it while closing,
 * minimising or leaving still submits. Anything unreadable
 * counts as not a reload, so the saved session is then checked
 * the careful way (see the resume effect).
 */
function isReload(): boolean {
  try {
    // The navigation entries are PerformanceNavigationTiming —
    // the one entry kind that carries the navigation type.
    const entries = performance.getEntriesByType(
      "navigation",
    ) as PerformanceNavigationTiming[];
    return isReloadNavigation(entries);
  } catch {
    return false;
  }
}

/**
 * The exam room, shared by the mock exam and practice by subject.
 *
 * - `shuffle`: shuffle the question order once when the session
 *   starts — only inside each subject, so English questions stay in
 *   the English section and each student gets their own random order
 *   within every subject; answers stay tracked by the original
 *   question, so scoring and review always use the assembled order.
 * - Subjects run one after the other, English first. While one
 *   subject is open the others are locked; submitting a subject
 *   closes it for good, and the student then picks which of the
 *   subjects left to start next. Submitting the last subject
 *   submits the whole exam.
 * - `autoSubmitOnLeave`: only the timed mock — closing, minimising
 *   or leaving the page submits with the answers given so far,
 *   and the student cannot continue that sitting. A refresh
 *   fires the same leave handlers as a close, so the leave
 *   submit keeps the saved session (see fireAutoSubmit): the
 *   refreshed page resumes the same test, same place, answers
 *   kept, and the final submit replaces the leave submit's
 *   saved attempt on the server — one attempt, never two.
 *   Practice sessions are never auto-submitted.
 * - A timed session counts down from a fixed deadline, so a slow
 *   tab cannot stretch it, and submits itself when time runs out.
 * - On submit the exam room sends ONLY question ids + chosen
 *   answers to POST /api/attempts, and the server scores it
 *   there — the score is never computed in the browser, because
 *   the browser never holds the correct answers (see
 *   src/lib/jamb.ts toClientExam and src/lib/scoring.ts). The
 *   server sends back the result and the review, which are stored
 *   in sessionStorage, and the student is taken to /results.
 *   When `persist` is set, the attempt is ALSO saved to the
 *   student's account for their progress history. The submission
 *   is a few KB (ids + answers only), so it fits the keepalive
 *   limit: the finishing submit is one awaited fetch with
 *   keepalive, and the leave auto-submit (closing, minimising,
 *   refreshing — see fireAutoSubmit) sends the same body shape
 *   the same way, so it survives the page going away — no
 *   sendBeacon either way. The submission is written to
 *   sessionStorage first, before the request, so if the page
 *   dies before the score comes back the results page can
 *   re-score it from there (without saving again) instead of
 *   losing the attempt.
 * - The exam the room works with is the exam SHELL: the mode,
 *   title, timing, and — per subject — the question ids, in exam
 *   order (see src/lib/examDelivery). No stems reach the browser
 *   at page load: each stem is fetched one at a time from
 *   GET /api/exam-questions, by its index into the pinned exam
 *   on the server, only when the student opens that question.
 *   The browser holds the stems the student has actually opened
 *   — never the whole mock or the whole practice subject at
 *   once. While the student reads one question, the next
 *   question's stem is prefetched in the background (see the
 *   prefetch effect below), so moving on never waits on the
 *   network — one question only, and a prefetched stem never
 *   counts as a view: the view is recorded by the display fetch
 *   when the student opens it. Nothing in this room ever reads
 *   a correct answer — there is none to read: the stems arrive
 *   without answers (see toClientExam), and the score is
 *   computed server-side.
 * - A saved session from before this delivery change still
 *   holds the full client-safe exam, and still resumes exactly
 *   as before — its questions are already in the save, so no
 *   fetch is needed for them (see src/lib/inProgress).
 * - `subscribed`: whether the student has an active subscription.
 *   Without one, the first 10 answers are free; on the 10th answer
 *   the test pauses at the paywall and the student must subscribe
 *   to continue — or finish here, submitting with the 10 answers
 *   they gave, so the session is saved and shows in their account
 *   like any paid session. A subscriber is never stopped. A free
 *   user may also OPEN only 10 distinct questions in a test: the
 *   server refuses an 11th with a 402, and the room shows the
 *   subscribe prompt for that question instead of a load error
 *   (see the fetch effect below). Re-opening a question already
 *   opened always works, and a subscriber is never refused.
 * - `sessionKey`: the identity of this test (subjects, timing,
 *   shuffle). The in-progress session — the exam shell (or the
 *   assembled exam, on saves from before the delivery fix), the
 *   answers, the order, the position and the start time — is saved
 *   to sessionStorage under it, so a student who leaves to pay,
 *   refreshes the page mid-test, and comes back resumes THIS test
 *   from where they stopped, with no answer lost. The save is
 *   cleared when the test is finished, and the save effect stops
 *   writing once finished — otherwise the re-render from
 *   submitting a subject would write the session straight back
 *   after the clear, and reopening the test would resume a
 *   finished exam. The leave auto-submit keeps the save (a
 *   refresh must resume) and leaves a marker naming the sitting
 *   it submitted instead (see markLeaveSubmitted). On mount the
 *   room checks both: a stored result for this exact sitting
 *   proves it is finished, and a fresh visit (not a refresh) to
 *   a sitting the marker names was already submitted — either
 *   way the saved session is dropped instead of resumed.
 * - `priceNgn`: the monthly price, shown only on the paywall.
 */
export default function ExamRoom({
  shell,
  shuffle,
  autoSubmitOnLeave,
  persist,
  subscribed,
  sessionKey,
  priceNgn,
}: {
  shell: ExamShell;
  shuffle: boolean;
  autoSubmitOnLeave: boolean;
  persist?: boolean;
  subscribed: boolean;
  sessionKey: string;
  priceNgn: number;
}) {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>("ready");
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  // The order this student sees the questions in, as original
  // question indexes: order[pos] is the question shown at display
  // number pos + 1. Fixed once when the session starts — it never
  // reshuffles during the attempt.
  const [order, setOrder] = useState<number[] | null>(null);
  const [current, setCurrent] = useState(0);
  // Subject sections the student has submitted — closed for good,
  // they cannot go back to them. And the section being worked on
  // right now, or null while the student is choosing which subject
  // to start next. English (section 0) is always first.
  const [finishedSections, setFinishedSections] = useState<number[]>([]);
  const [activeSection, setActiveSection] = useState<number | null>(null);
  // The submit-subject button asks twice: one tap arms it, the next
  // submits. Submitting a subject closes it, so a stray tap must
  // never do it.
  const [confirmSubmitSection, setConfirmSubmitSection] = useState(false);
  // The numbered navigator (numbered buttons) — open by default; the
  // student can hide it to get it out of the way.
  const [navOpen, setNavOpen] = useState(true);
  const [secondsLeft, setSecondsLeft] = useState(0);
  // The exam actually being taken, on a resume from before the
  // delivery fix: that save still holds the full client-safe
  // exam, so its questions are already here and nothing is
  // fetched for them. New saves hold only the shell — the page
  // prop below is the exam then, and each stem is fetched as
  // the student opens its question (see the fetch effect).
  const [restoredExam, setRestoredExam] = useState<ClientExam | null>(null);
  // The sections of the test being taken — subject and length —
  // from the restored exam on a legacy resume, otherwise from
  // the shell. Everything below (ranges, counts, the submit)
  // reads these, never a question stem.
  const sectionDefs = restoredExam
    ? restoredExam.sections.map((s) => ({ subject: s.subject, length: s.questions.length }))
    : shell.sections.map((s) => ({ subject: s.subject, length: s.questionIds.length }));
  const totalQuestions = sectionDefs.reduce((sum, s) => sum + s.length, 0);
  const examMode = restoredExam?.mode ?? shell.mode;
  const examTitle = restoredExam?.title ?? shell.title;
  const examDurationMin = restoredExam?.durationMin ?? shell.durationMin;
  const examQuestionIds = restoredExam
    ? restoredExam.questions.map((q) => q.id)
    : shell.questionIds;
  const examSubjects = sectionDefs.map((s) => s.subject);
  // The stems fetched so far, by assembled question index: only
  // the questions the student has actually opened. A question
  // is fetched once and kept for the rest of the attempt, so
  // going back to it never refetches — but nothing the student
  // has not opened is ever in here.
  const [loaded, setLoaded] = useState<Map<number, ClientQuestion>>(new Map());
  // The fetch for the question on screen failed (the test is
  // gone from the server, or the network dropped). The student
  // can retry it — nothing else about the attempt is lost.
  const [loadError, setLoadError] = useState<string | null>(null);
  // The assembled index of the question on screen whose stem the
  // server refused because the free view budget is spent — 10
  // distinct questions opened in this test, and this is an 11th.
  // The room shows the subscribe prompt for that question
  // instead of a load error; going back to a question already
  // opened loads it as normal, so the number stays tied to the
  // refused question, not to the room.
  const [viewPaywalledFor, setViewPaywalledFor] = useState<number | null>(null);
  // Bumped by the retry button so the fetch effect runs again
  // for the same question.
  const [fetchAttempt, setFetchAttempt] = useState(0);
  // Which assembled indices the server has recorded a view
  // for. A stem fetched by the display fetch counts at once; a
  // stem that arrived by prefetch counts only once the
  // recording fetch for it has landed. A ref, not state: it
  // never changes what renders, only which fetches the effects
  // fire — and it is the client side of the view budget (see
  // the display fetch below and prefetch=1 on the endpoint).
  const recordedRef = useRef<Set<number>>(new Set());
  // Recording fetches in flight, by assembled index, so the
  // display fetch never fires two of them for one question:
  // the effect re-runs whenever `loaded` changes, and a
  // recording already running must not be started again.
  const recordingRef = useRef<Set<number>>(new Set());
  // The one prefetch in flight, if any — its index and its
  // abort controller, so a prefetch for a question that is no
  // longer next is stopped instead of landing late.
  const prefetchRef = useRef<{ index: number; controller: AbortController } | null>(null);
  // False until the first client-side check for a saved session has
  // run — the room shows a loading note until then, so a resumed
  // test never flashes the wrong ready screen first.
  const [booted, setBooted] = useState(false);
  const startedAtRef = useRef<number>(0);
  // One submit slot per attempt, shared by the normal submit and
  // the timer submit, so a finished test is never submitted
  // twice. The leave auto-submit has its OWN slot below: it
  // fires on a refresh too (the leave handlers cannot tell a
  // refresh from a close), and the test it submits must still
  // be finishable by hand once the refresh resumes it — a
  // shared slot would already be claimed by then. The two
  // submits are one saved attempt on the server (same session
  // key, same start time — see POST /api/attempts), and the
  // leave submit never fires after a final submit in this page
  // (submittedRef below), so nothing is ever submitted twice.
  const submitterRef = useRef(createSubmitOnce());
  const leaveSubmitterRef = useRef(createSubmitOnce());
  const questionRef = useRef<HTMLDivElement | null>(null);
  const answersRef = useRef<(number | null)[]>([]);
  // The test identity finish() needs — mode, title, timing, the
  // question ids in exam order and the subjects — mirrored for
  // finish(): the values are props and state, and finish runs
  // from timers and leave handlers outside a render, so it reads
  // the ref, not the render.
  const examMetaRef = useRef<{
    mode: "mock" | "practice";
    title: string;
    durationMin: number | null;
    questionIds: string[];
    subjects: typeof examSubjects;
  } | null>(null);
  // The display order, mirrored for finish(): the order is state,
  // and finish runs from timers and leave handlers outside a
  // render, so it reads the ref, not the state.
  const orderRef = useRef<number[] | null>(null);
  // True once this attempt has been submitted — the save effect
  // below stops writing then, so a submitted session is never
  // saved back into storage by a later re-render.
  const submittedRef = useRef(false);
  // Mirrors the paywall stage for the leave handlers, which run
  // outside React state: leaving to pay must NOT auto-submit.
  const paywallRef = useRef(false);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    orderRef.current = order;
  }, [order]);

  useEffect(() => {
    examMetaRef.current = {
      mode: examMode,
      title: examTitle,
      durationMin: examDurationMin,
      questionIds: examQuestionIds,
      subjects: examSubjects,
    };
  }, [examMode, examTitle, examDurationMin, examQuestionIds, examSubjects]);

  useEffect(() => {
    paywallRef.current = stage === "paywall";
  }, [stage]);

  // Resume a saved session for this exact test, if there is one:
  // the student left to subscribe (or left a practice session),
  // refreshed the page mid-test, and has come back. With 10
  // answers already given and no active subscription, they land
  // straight back at the paywall — there is no way to answer an
  // 11th question without paying.
  // This MUST run in an effect: sessionStorage exists only in the
  // browser, so the restore cannot happen during render (the server
  // render has no storage to read). The loading gate above means
  // the one extra render is invisible.
  /* eslint-disable react-hooks/set-state-in-effect -- client-only restore, see above */
  useEffect(() => {
    const saved = loadInProgress(sessionStorage, sessionKey);
    // A test this student already submitted must never resume.
    // The submit clears the saved session, but a save left from
    // before that fix — or written back after the clear by the
    // re-render that submitted the last subject — can still be
    // here. A stored result for this exact sitting proves it is
    // finished, so drop the leftover instead of resuming it.
    // The result names its sitting by session key AND start
    // time: the same test taken again later (the mock group
    // cycles back to this one, a practice subject keeps its
    // settings) carries the same session key but a different
    // start time, and an old result must never block the new
    // sitting from resuming — above all on a refresh.
    let alreadyFinished = false;
    try {
      const raw = sessionStorage.getItem(RESULT_STORAGE_KEY);
      if (raw && saved) {
        const prev = JSON.parse(raw) as Partial<StoredResult>;
        alreadyFinished =
          prev?.sessionKey === sessionKey && prev?.startedAt === saved.startedAt;
      }
    } catch {
      // An unreadable result is treated as no result: the saved
      // session below is what decides.
    }
    if (alreadyFinished) {
      clearInProgress(sessionStorage, sessionKey);
      clearLeaveSubmitted(sessionStorage, sessionKey);
      setBooted(true);
      return;
    }
    if (saved) {
      // The leave auto-submit (closing, minimising or leaving a
      // timed mock) submits the sitting but keeps the saved
      // session, because a refresh fires the same leave handlers
      // as a close and the refresh must come back to the same
      // test, same place, answers kept. The new page can tell
      // them apart: a refresh is a "reload" navigation and
      // resumes below; a fresh visit back to this test (the back
      // button from the results, a link) whose saved sitting was
      // leave-submitted — the marker the leave submit left
      // behind names it — was already submitted, so the save is
      // dropped and the student starts again, never continuing
      // a submitted test. A marker for a different sitting never
      // blocks this one, and leaving to pay writes no marker, so
      // the return from paying still resumes exactly as before.
      if (
        !isReload() &&
        loadLeaveSubmitted(sessionStorage, sessionKey) === saved.startedAt
      ) {
        clearInProgress(sessionStorage, sessionKey);
        clearLeaveSubmitted(sessionStorage, sessionKey);
        setBooted(true);
        return;
      }
      // A shell save is this test only when its ids are the
      // ids of the test on this page: the pinned exam is the
      // same for every visit to this test, so a shell with
      // different ids is a stale save from an expired pin, not
      // this test — starting fresh is safer than resuming
      // answers against the wrong questions. A legacy save
      // (full exam, from before the delivery fix) resumes
      // exactly as before: its questions are already in it.
      const savedShell = saved.shell;
      if (
        savedShell &&
        (savedShell.questionIds.length !== shell.questionIds.length ||
          savedShell.questionIds.some((id, i) => id !== shell.questionIds[i]))
      ) {
        clearInProgress(sessionStorage, sessionKey);
        setBooted(true);
        return;
      }
      if (saved.exam) setRestoredExam(saved.exam);
      setOrder(saved.order);
      setAnswers(saved.answers);
      setCurrent(saved.current);
      startedAtRef.current = saved.startedAt;
      setFinishedSections(saved.finishedSections ?? []);
      if (typeof saved.activeSection === "number" || saved.activeSection === null) {
        setActiveSection(saved.activeSection);
      } else {
        // A save from before subjects were locked: resume in the
        // section the student was on.
        const savedSections = savedShell
          ? savedShell.sections.map((s) => s.questionIds.length)
          : saved.exam
            ? saved.exam.sections.map((s) => s.questions.length)
            : [];
        let start = 0;
        let idx = 0;
        for (let i = 0; i < savedSections.length; i += 1) {
          const len = savedSections[i];
          if (saved.current >= start && saved.current < start + len) {
            idx = i;
            break;
          }
          start += len;
        }
        setActiveSection(idx);
      }
      const answered = saved.answers.filter((a) => a !== null).length;
      if (paywallReached(answered, subscribed)) {
        paywallRef.current = true;
        setStage("paywall");
      } else {
        setStage("taking");
      }
    }
    setBooted(true);
    // Runs once, on mount: the saved session belongs to this visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Keep the in-progress session saved as the student answers, so
  // leaving to pay (or leaving a practice session) loses nothing.
  // Once submitted, nothing more is written: the submit already
  // cleared the save, and a write here would bring the finished
  // session back to life on the next visit.
  useEffect(() => {
    if (submittedRef.current) return;
    if (!booted || (stage !== "taking" && stage !== "paywall") || !order) return;
    // A legacy resume saves the restored exam back, exactly as
    // before; a new session saves only the shell — the stems are
    // fetched again from the pinned exam on resume, so the save
    // never holds questions the student has not opened yet.
    saveInProgress(sessionStorage, sessionKey, {
      ...(restoredExam ? { exam: restoredExam } : { shell }),
      answers,
      order,
      current,
      startedAt: startedAtRef.current,
      finishedSections,
      activeSection,
    });
  }, [answers, order, current, stage, booted, sessionKey, shell, restoredExam, finishedSections, activeSection]);

  // While the session is going, the site header and footer
  // navigation is gone entirely (see examLock): the student
  // cannot tap away from the test. The flag stays set through
  // the paywall too — the links stay gone until the test is
  // submitted, and the student leaves to subscribe through the
  // paywall card's own Subscribe link. The flag clears when the
  // session ends or this page unmounts, so navigation always
  // comes back. The flag carries which kind of test it is, so
  // the header names the right one ("Mock exam in progress" vs
  // "Practice in progress").
  useEffect(() => {
    setExamActive(
      stage === "taking" || stage === "paywall" ? (examMetaRef.current?.mode ?? null) : null,
    );
    return () => setExamActive(null);
  }, [stage]);

  const finish = useCallback(
    async (finalAnswers: (number | null)[], wasAuto: boolean) => {
      const examNow = examMetaRef.current;
      if (!examNow || !submitterRef.current.tryClaim()) return;
      // The test is done — stop the save effect writing anything
      // more, then drop the saved session (and any leave-submit
      // marker for this sitting) so a later visit starts a fresh
      // test instead of resuming this one.
      submittedRef.current = true;
      clearInProgress(sessionStorage, sessionKey);
      clearLeaveSubmitted(sessionStorage, sessionKey);
      // Send ONLY question ids + chosen answers. The correct
      // answers are not in this browser to send, and the score is
      // computed by the server from its own banks — a tampered
      // client cannot inflate it, because there is no score field
      // here to lie about. See POST /api/attempts.
      const submission: ScoreSubmission = {
        mode: examNow.mode,
        title: examNow.title,
        durationMin: examNow.durationMin,
        subjects: examNow.subjects,
        answers: examNow.questionIds.map((id, i) => ({
          id,
          chosen: finalAnswers[i] ?? null,
        })),
        order: orderRef.current ?? undefined,
        autoSubmitted: wasAuto,
        sessionKey,
        // The sitting's identity with the session key (see
        // ScoreSubmission): the leave auto-submit of this
        // sitting sent the same pair, so the server replaces
        // its saved attempt with this final one instead of
        // keeping both.
        startedAt: startedAtRef.current || undefined,
        save: persist === true,
      };
      // Write the submission to storage BEFORE the request, while
      // this page is still alive: if the page dies before the
      // score comes back (tab closed mid-submit), the results
      // page re-scores it from here instead of losing the attempt.
      // It is cleared below once the score is in.
      try {
        const pending: PendingSubmission = { submission, subscribed };
        sessionStorage.setItem(PENDING_STORAGE_KEY, JSON.stringify(pending));
      } catch {
        // sessionStorage unavailable — the score still comes back
        // on this page; only the mid-submit recovery is lost.
      }
      let stored: StoredResult | null = null;
      try {
        // One awaited fetch, with keepalive: the body is a few KB
        // (ids + answers only), so it fits the keepalive limit —
        // and keepalive is what lets this request survive the
        // page going away when a student leaves mid-mock. There
        // is no beacon path and no second body shape.
        const res = await fetch("/api/attempts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(submission),
          keepalive: true,
        });
        if (res.ok) {
          const data = (await res.json()) as {
            result?: unknown;
            review?: unknown;
            savedToAccount?: unknown;
          };
          if (
            data.result &&
            typeof data.result === "object" &&
            Array.isArray(data.review)
          ) {
            stored = {
              result: data.result as StoredResult["result"],
              review: data.review as ReviewItem[],
              subscribed,
              order: orderRef.current ?? undefined,
              sessionKey,
              startedAt: startedAtRef.current || undefined,
              savedToAccount: data.savedToAccount === true,
            };
            try {
              sessionStorage.removeItem(PENDING_STORAGE_KEY);
            } catch {
              // Nothing to clear, or the store is unavailable.
            }
          }
        }
      } catch {
        // The request never reached the server (or the score
        // never came back) — the pending submission above is what
        // the results page re-scores from. The attempt is not
        // lost: the results page retries the same submission.
      }
      if (stored) {
        try {
          sessionStorage.setItem(RESULT_STORAGE_KEY, JSON.stringify(stored));
        } catch {
          // sessionStorage full or unavailable — the results page will
          // say the result could not be kept and offer a fresh start.
        }
      }
      router.push("/results");
    },
    [router, persist, sessionKey, subscribed],
  );

  // Submit this attempt automatically, with the answers given so
  // far, because the student closed, minimised, switched away from
  // or otherwise left the page. Fires at most once per page, and
  // never after a final submit in this page (the normal or
  // timed-out submit already saved the attempt). Never fires at
  // the paywall: leaving to subscribe is not leaving the test, and
  // the saved session is what brings them back. Never fires with
  // nothing answered: leaving a test the student never started
  // must not submit it — the pinned session stays and they resume
  // it instead, and no review of questions they never answered is
  // shown.
  //
  // This is its OWN submit, not finish(): a refresh fires the
  // same leave handlers as a close, and the refresh must come
  // back to the same test, same place, answers kept — so the
  // saved session is NOT dropped here and no result is written
  // (a stored result would tell the resumed page the test is
  // finished). Instead a marker is left naming the sitting this
  // submit submitted (see markLeaveSubmitted): the resumed page
  // tells a refresh from a fresh visit (isReload) and resumes
  // only the refresh, while a fresh visit back to a submitted
  // sitting starts again. The final submit of the sitting
  // carries the same session key and start time, so the server
  // replaces this submit's saved attempt with the final one —
  // one attempt, one mock-group step, never two. The pending
  // submission is written as finish() writes it, so the results
  // page can re-score this submit when the student lands there
  // after minimising or switching away. The request goes by
  // fetch with keepalive: the small ids-and-answers body fits
  // the keepalive limit, so it survives the page going away.
  const fireAutoSubmit = useCallback(() => {
    if (submittedRef.current) return;
    if (
      !shouldAutoSubmitOnLeave(
        autoSubmitOnLeave,
        paywallRef.current,
        answersRef.current,
      )
    )
      return;
    const examNow = examMetaRef.current;
    if (!examNow || !leaveSubmitterRef.current.tryClaim()) return;
    const finalAnswers = answersRef.current;
    const submission: ScoreSubmission = {
      mode: examNow.mode,
      title: examNow.title,
      durationMin: examNow.durationMin,
      subjects: examNow.subjects,
      answers: examNow.questionIds.map((id, i) => ({
        id,
        chosen: finalAnswers[i] ?? null,
      })),
      order: orderRef.current ?? undefined,
      autoSubmitted: true,
      sessionKey,
      startedAt: startedAtRef.current || undefined,
      save: persist === true,
    };
    // Written before the request, while this page is still
    // alive, exactly as finish() writes it: if the score never
    // comes back, the results page re-scores from here.
    try {
      const pending: PendingSubmission = { submission, subscribed };
      sessionStorage.setItem(PENDING_STORAGE_KEY, JSON.stringify(pending));
    } catch {
      // sessionStorage unavailable — the submit below still goes
      // out; only the results-page recovery is lost.
    }
    if (startedAtRef.current) {
      markLeaveSubmitted(sessionStorage, sessionKey, startedAtRef.current);
    }
    // Fire and forget: the response is never read here (no
    // result is stored — see above), and during an unload it
    // may never arrive. keepalive is what lets the request
    // survive the page going away.
    fetch("/api/attempts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(submission),
      keepalive: true,
    }).catch(() => {
      // The request never reached the server — the pending
      // submission above is what the results page re-scores
      // from, exactly as a mid-submit page death does today.
    });
    // Minimising or switching away keeps the page alive: land
    // the student on the results, so they cannot continue a
    // submitted test. During an unload (close, refresh) this
    // navigation simply never happens — the page is already
    // going away, and a refresh reloads this test and resumes.
    router.push("/results");
  }, [autoSubmitOnLeave, persist, router, sessionKey, subscribed]);

  // Leaving a timed mock while it is still going submits the
  // answers given so far. Minimising, switching tabs or apps, and
  // locking the screen hide the page; closing, refreshing or
  // navigating away unloads it. The handlers cannot tell a
  // refresh from a close — both fire them — so the submit they
  // fire keeps the saved session (see fireAutoSubmit) and the
  // reloaded page resumes the test where the student left it,
  // while closing, minimising or leaving still submits for
  // good. No leave-confirmation prompt is shown: the submit is
  // automatic, and a prompt the student could cancel would
  // conflict with a submit that already fired.
  useEffect(() => {
    if (stage !== "taking" || !autoSubmitOnLeave) return;
    const onHidden = () => {
      if (document.visibilityState === "hidden") fireAutoSubmit();
    };
    const onBeforeUnload = () => fireAutoSubmit();
    const onPageHide = () => fireAutoSubmit();
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("pagehide", onPageHide);
      // Leaving by the back button or an in-app link unmounts this
      // page; fireAutoSubmit itself refuses a second submit after
      // a normal or timed-out submit in this page.
      fireAutoSubmit();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, autoSubmitOnLeave]);

  function startSession() {
    // eslint-disable-next-line react-hooks/purity -- starting the test is a user gesture, not a render: the start time is read once, when the student taps Start, and the timer is a fixed deadline from it.
    startedAtRef.current = Date.now();
    if (examDurationMin !== null) setSecondsLeft(examDurationMin * 60);
    // Shuffle once, here, when the student starts — inside each
    // subject only, so English stays first and the other subjects
    // follow one after the other, each with its own random order.
    // It stays fixed for the whole attempt. When shuffling is off
    // this is the assembled order.
    setOrder(
      questionDisplayOrder(
        sectionDefs.map((s) => s.length),
        shuffle,
      ),
    );
    setAnswers(Array(totalQuestions).fill(null));
    // English first — the other subjects open one after the other,
    // each only once the one before it is submitted.
    setFinishedSections([]);
    setActiveSection(0);
    setConfirmSubmitSection(false);
    setCurrent(0);
    setStage("taking");
  }

  // Record one answer. On the 10th free answer the test pauses at
  // the paywall — the student must subscribe to answer any more.
  // The progress save above runs on the new answers, so nothing is
  // lost when they leave to pay.
  function chooseAnswer(optionIndex: number) {
    const next = answers.map((a, i) => (i === displayIndex ? optionIndex : a));
    setAnswers(next);
    // Answering disarms a half-tapped submit, so a stray tap from
    // before never closes the subject.
    setConfirmSubmitSection(false);
    const answered = next.filter((a) => a !== null).length;
    if (paywallReached(answered, subscribed)) {
      // Set the flag at once, not only on the next render: the
      // student could close the tab in the same instant, and the
      // leave handler must already know not to auto-submit.
      paywallRef.current = true;
      setStage("paywall");
    }
  }

  // Jump to a numbered question from the navigator. On a small
  // screen the navigator sits above the question, so bring the
  // question into view; "nearest" scrolls only as far as needed,
  // so on a wide screen — where the question is already visible —
  // nothing moves.
  function goToQuestion(displayPosition: number) {
    setCurrent(displayPosition);
    questionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  // Countdown — submits itself when time runs out. The deadline is
  // fixed at start time, so a slow tab or a paused interval cannot
  // stretch it. The deadline keeps running while the student is at
  // the paywall (they cannot answer meanwhile); on return, the
  // remaining time is what is left of the original 2 hours.
  useEffect(() => {
    if (stage !== "taking" || examDurationMin === null) return;
    const endsAt = startedAtRef.current + examDurationMin * 60 * 1000;
    const tick = () => {
      const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left <= 0) finish(answersRef.current, false);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, examDurationMin]);

  const answeredCount = answers.filter((a) => a !== null).length;
  // The original question shown at the current display position.
  // `current` is the display number (1..N in the order this student
  // sees); `displayIndex` is the assembled question number, which is
  // what answers are recorded against.
  const displayIndex = order ? order[current] : current;
  // The subject sections, in the order they run — English first,
  // then the other subjects one after the other. Each section holds
  // a contiguous run of display positions, because the display order
  // only shuffles inside a section, never across one.
  const sectionRanges = sectionDefs.map((section, i) => ({
    subject: section.subject,
    start: sectionDefs.slice(0, i).reduce((sum, s) => sum + s.length, 0),
    length: section.length,
  }));
  const currentSectionIndex =
    activeSection ??
    Math.max(
      0,
      sectionRanges.findIndex(
        (r) => current >= r.start && current < r.start + r.length,
      ),
    );
  const currentSection = sectionRanges[currentSectionIndex] ?? {
    subject: sectionDefs[0]?.subject ?? "english",
    start: 0,
    length: totalQuestions,
  };
  // The question number inside this subject (1..N in the section),
  // which is what the student sees on the question and the navigator.
  const withinSection = current - currentSection.start;
  // How many the student has answered in each section, for the
  // section tabs.
  const sectionAnswered = sectionRanges.map((range) => {
    if (!order) return 0;
    let n = 0;
    for (let pos = range.start; pos < range.start + range.length; pos += 1) {
      if (answers[order[pos]] != null) n += 1;
    }
    return n;
  });
  // Start a subject section: it becomes the one open section, at
  // its first unanswered question (or its first question when all
  // are answered). The other subjects stay locked until this one is
  // submitted.
  function startSection(sectionIndex: number) {
    const range = sectionRanges[sectionIndex];
    if (!range || !order) return;
    setActiveSection(sectionIndex);
    setConfirmSubmitSection(false);
    for (let pos = range.start; pos < range.start + range.length; pos += 1) {
      if (answers[order[pos]] == null) {
        setCurrent(pos);
        questionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        return;
      }
    }
    setCurrent(range.start);
    questionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  // Jump to a subject section. A submitted section is closed for
  // good, and a not-yet-started one is locked while another subject
  // is open — the student only ever has one subject open at a time,
  // and picks the next one once the open one is submitted.
  function goToSection(sectionIndex: number) {
    if (finishedSections.includes(sectionIndex)) return;
    if (activeSection !== null && sectionIndex !== activeSection) return;
    startSection(sectionIndex);
  }
  // Submit the open subject: it closes for good. With no subjects
  // left, that submits the whole exam. With one left, it opens
  // straight away; with more than one, the student picks the next
  // subject to start.
  function submitSection() {
    if (activeSection === null || !order) return;
    const finished = [...finishedSections, activeSection];
    setFinishedSections(finished);
    setConfirmSubmitSection(false);
    const remaining = sectionRanges.map((_, i) => i).filter((i) => !finished.includes(i));
    if (remaining.length === 0) {
      finish(answers, false);
      return;
    }
    if (remaining.length === 1) {
      startSection(remaining[0]);
      return;
    }
    setActiveSection(null);
  }
  // The numbered navigator shows only the section the student is
  // in, numbered 1..N inside that subject — the section tabs switch
  // subjects. `displayPosition` is offset back to the whole exam so
  // jumping still lands on the right question.
  const navEntries = questionNavigator(
    order
      ? order.slice(currentSection.start, currentSection.start + currentSection.length)
      : Array.from({ length: totalQuestions }, (_, i) => i).slice(
          currentSection.start,
          currentSection.start + currentSection.length,
        ),
    withinSection,
    answers,
  ).map((entry) => ({
    ...entry,
    displayPosition: entry.displayPosition + currentSection.start,
  }));
  // The question on screen: from the restored exam on a legacy
  // resume, otherwise from the stems fetched so far — undefined
  // while its fetch is still running, or when it failed.
  const currentQuestion = restoredExam
    ? restoredExam.questions[displayIndex]
    : loaded.get(displayIndex);
  const currentSubject = currentQuestion
    ? practiceSubjectBySlug(currentQuestion.subject)
    : practiceSubjectBySlug(currentSection.subject);
  // Fetch the stem of the question on screen, one at a time,
  // from the pinned exam on the server. On a legacy resume the
  // questions are already in the restored exam and nothing is
  // fetched. A failed fetch leaves the answers alone — the
  // display fetch retries transient failures automatically
  // before the retry card below shows, and moving to another
  // question fetches that one instead. A 402 with
  // needsSubscription is NOT a failure: the free view budget is
  // spent, so the room shows the subscribe prompt for this
  // question instead of a load error — the question is not
  // broken, it is behind the subscription.
  //
  // A stem that arrived by prefetch is already on screen, so
  // the student sees it at once — but its view has not been
  // recorded yet (a prefetch never counts as a view). Opening
  // it fires the same fetch again, in the background, to
  // record the view: the stem stays on screen whatever that
  // fetch does, and a failed recording is retried when the
  // student comes back to the question. If the recording is
  // refused with a 402 — the budget was spent on other
  // questions after the prefetch landed — the subscribe prompt
  // shows instead of the prefetched stem (see the render
  // below): a free user never sees an 11th stem.
  /* eslint-disable react-hooks/set-state-in-effect -- fetch result lands in state, see above */
  useEffect(() => {
    if (restoredExam) return;
    if (stage !== "taking" || activeSection === null || !order) return;
    const index = order[current];
    if (index === undefined) return;
    // Already on screen with its view recorded: nothing to fetch.
    if (loaded.has(index) && recordedRef.current.has(index)) return;
    let cancelled = false;
    if (loaded.has(index)) {
      // Prefetched stem on screen: show it at once and record
      // the view in the background.
      if (recordingRef.current.has(index)) return;
      recordingRef.current.add(index);
      setLoadError(null);
      fetchQuestionStem(sessionKey, index, false)
        .then((question) => {
          recordingRef.current.delete(index);
          if (cancelled) return;
          if (question === null) {
            setViewPaywalledFor(index);
            return;
          }
          recordedRef.current.add(index);
          setLoaded((prev) => {
            const next = new Map(prev);
            next.set(index, question);
            return next;
          });
        })
        .catch(() => {
          recordingRef.current.delete(index);
          // Silent: the prefetched stem is on screen, and the
          // recording is retried when the student comes back
          // to this question.
        });
      return () => {
        cancelled = true;
      };
    }
    // Not loaded: fetch it for display — the question appears
    // only when its stem arrives. A transient failure (a
    // dropped request on a slow connection, a 5xx) is retried
    // automatically a few times while the loading card stays
    // up; only when every attempt has failed does the retry
    // card show. A 402 is never retried: the subscribe prompt
    // shows at once, as before.
    setLoadError(null);
    fetchQuestionStemForDisplay(sessionKey, index, () => cancelled)
      .then((question) => {
        if (cancelled) return;
        if (question === null) {
          setViewPaywalledFor(index);
          return;
        }
        recordedRef.current.add(index);
        setLoaded((prev) => {
          const next = new Map(prev);
          next.set(index, question);
          return next;
        });
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError("Could not load this question. Check your connection and try again.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [stage, activeSection, current, order, restoredExam, loaded, sessionKey, fetchAttempt]);
  /* eslint-enable react-hooks/set-state-in-effect */
  // Prefetch the next question's stem while the student reads
  // this one, so moving on never waits on the network. One
  // question only — the next in this section, never past its
  // end (Previous/Next and the navigator all stay inside the
  // section) — and never a question already opened: a stem
  // already in `loaded` is shown from there. The prefetch never
  // records a view and never shows an error: a failed prefetch
  // just means the next question is fetched when the student
  // gets to it, exactly as before, and a 402 means the display
  // fetch will show the subscribe prompt then. A prefetch for a
  // question that is no longer next is aborted, so a slow
  // connection is never spent on a stem the student moved past.
  useEffect(() => {
    if (restoredExam) return;
    if (stage !== "taking" || activeSection === null || !order) return;
    if (!currentQuestion) return;
    const nextIndex = order[current + 1];
    // The target changed: stop a prefetch for a question that
    // is no longer next.
    if (prefetchRef.current && prefetchRef.current.index !== nextIndex) {
      prefetchRef.current.controller.abort();
      prefetchRef.current = null;
    }
    if (withinSection >= currentSection.length - 1) return;
    if (nextIndex === undefined || loaded.has(nextIndex)) return;
    // Already prefetching this exact question: leave it alone.
    if (prefetchRef.current?.index === nextIndex) return;
    const controller = new AbortController();
    prefetchRef.current = { index: nextIndex, controller };
    fetchQuestionStem(sessionKey, nextIndex, true, controller.signal)
      .then((question) => {
        if (prefetchRef.current?.index === nextIndex) prefetchRef.current = null;
        if (question === null) return;
        setLoaded((prev) => {
          if (prev.has(nextIndex)) return prev;
          const next = new Map(prev);
          next.set(nextIndex, question);
          return next;
        });
      })
      .catch(() => {
        if (prefetchRef.current?.index === nextIndex) prefetchRef.current = null;
        // Silent: the next question is fetched on display.
      });
  }, [stage, activeSection, current, order, restoredExam, currentQuestion, loaded, sessionKey, withinSection, currentSection.length]);
  // Where the student comes back to after paying: this exact test,
  // with its subjects, shuffle and timing in the address. The saved
  // session in sessionStorage is what restores the same questions
  // and answers — the address only has to bring them to this page.
  const returnUrl =
    typeof window === "undefined"
      ? "/mock"
      : `${window.location.pathname}${window.location.search}`;

  if (!booted) {
    return (
      <div>
        <LabBackground />
        <div className="page-heading-panel">
          <h1 className="page-title">{examTitle}</h1>
        </div>
        <div className="card mt-6">
          <p className="text-sm text-slate-600">Loading your test…</p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <LabBackground />
      <div className="page-heading-panel">
        <h1 className="page-title">{examTitle}</h1>
      </div>

      {stage === "ready" && (
        <div className="card mt-6">
          <dl className="mt-1 grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Questions</dt>
              <dd className="font-bold">{totalQuestions}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Time</dt>
              <dd className="font-bold">
                {examDurationMin === null
                  ? "Untimed"
                  : `${examDurationMin} minutes`}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">Subjects</dt>
              <dd className="font-bold">
                {examSubjects.map((s) => practiceSubjectBySlug(s)?.name).join(" · ")}
              </dd>
            </div>
          </dl>

          {examMode === "mock" && (
            <div className="alert alert-warn mt-4" role="alert">
              <p className="font-bold">Do not leave this page once you start.</p>
              <p className="mt-1">
                Do not close, minimise, switch tabs or leave this page while you are writing. If
                you do, your mock exam will be submitted automatically with the answers you have
                given so far, and you will not be able to continue.
              </p>
            </div>
          )}
          {examMode === "practice" && (
            <p className="alert alert-info mt-4">
              Practise at your own pace — your answers are marked when you submit, with an
              explanation for each question. Your result is saved to your account.
            </p>
          )}
          <button type="button" onClick={startSession} className="btn btn-primary mt-4">
            Start {examMode === "mock" ? "mock exam" : "practice"}
            {examDurationMin !== null ? ` — ${examDurationMin} minutes` : ""}
          </button>
          <p className="mt-2 text-xs text-slate-500">
            {examDurationMin !== null
              ? "Once you start, the timer runs until you submit or time runs out."
              : "There is no timer — submit whenever you are ready."}
          </p>
        </div>
      )}

      {stage === "paywall" && (
        <div className="card mt-6">
          <p className="eyebrow">Full usage</p>
          <h2 className="section-title mt-1">You have used your 10 free answers</h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Subscribe for full usage — {formatNaira(priceNgn)} per month — to keep answering this{" "}
            {examMode === "mock" ? "mock exam" : "practice session"}. Your first 10
            answers are saved, and you will pick up from where you stopped.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link
              href={`/subscribe?next=${encodeURIComponent(returnUrl)}`}
              className="btn btn-primary"
            >
              Subscribe for full usage — {formatNaira(priceNgn)}/month
            </Link>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn btn-secondary"
            >
              I have subscribed — continue
            </button>
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Your answers are saved on this device. After paying you come back to this test and
            carry on — nothing you have answered is lost.
          </p>
          <div className="mt-4 border-t border-slate-200 pt-4">
            <p className="text-sm leading-relaxed text-slate-600">
              Or finish here instead — submit with the {answeredCount} answers you gave and see
              your result. The session will show in your account, and you won&apos;t be able to
              answer more on this test.
            </p>
            <button
              type="button"
              onClick={() => finish(answersRef.current, false)}
              className="btn btn-secondary mt-3"
            >
              Submit with my {answeredCount} answers
            </button>
          </div>
        </div>
      )}

      {stage === "taking" && (
        <div className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-tg-blue-deep to-tg-blue px-5 py-3.5 text-white shadow-[var(--shadow-card)]">
            <div>
              <p className="text-sm font-bold">{examTitle}</p>
              <p className="text-xs text-tg-mist">
                {activeSection === null ? (
                  <>
                    Choose your next subject · {answeredCount} of{" "}
                    {totalQuestions} answered
                  </>
                ) : (
                  <>
                    Question {withinSection + 1} of {currentSection.length}
                    {currentSubject ? ` · ${currentSubject.name}` : ""} · {answeredCount} of{" "}
                    {totalQuestions} answered
                  </>
                )}
              </p>
            </div>
            {examDurationMin !== null && (
              <p
                className={`font-mono text-2xl font-extrabold tabular-nums ${secondsLeft < 60 ? "text-red-300" : ""}`}
              >
                {formatDuration(secondsLeft)}
              </p>
            )}
          </div>
          {sectionDefs.length > 1 && (
            <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Subjects">
              {sectionRanges.map((range, i) => {
                const subject = practiceSubjectBySlug(range.subject);
                const isFinished = finishedSections.includes(i);
                const isActive = i === activeSection;
                // A finished subject is closed; a not-yet-started one
                // is locked while another subject is open. After a
                // subject is submitted, the ones left are free to
                // start — the student picks the next one.
                const canStart = !isFinished && (activeSection === null || isActive);
                const label = isFinished
                  ? `${subject?.name ?? range.subject} · Submitted`
                  : `${subject?.name ?? range.subject} · ${sectionAnswered[i] ?? 0}/${range.length}`;
                return (
                  <button
                    key={range.subject}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    disabled={!canStart}
                    onClick={() => goToSection(i)}
                    className={`rounded-full border px-4 py-2 text-sm font-bold transition-colors ${
                      isActive
                        ? "border-tg-blue bg-tg-blue text-white"
                        : isFinished
                          ? "border-slate-300 bg-slate-100 text-slate-400"
                          : canStart
                            ? "border-slate-300 bg-white text-slate-700 hover:border-tg-blue"
                            : "border-slate-200 bg-slate-50 text-slate-400"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
          {autoSubmitOnLeave && (
            <p className="alert alert-warn mt-3 text-xs font-semibold">
              Do not close, minimise or leave this page — leaving submits your mock exam
              automatically with the answers you have given so far.
            </p>
          )}

          {activeSection === null ? (
            <div className="card mt-4">
              <h2 className="text-lg font-extrabold tracking-tight text-tg-blue-deep">
                {finishedSections.length > 0
                  ? `${practiceSubjectBySlug(sectionRanges[finishedSections[finishedSections.length - 1]]?.subject ?? "english")?.name ?? "Subject"} submitted.`
                  : "Choose your next subject"}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Pick the subject to start next. Once you start one, the others stay locked until
                you submit it — and a submitted subject is closed for good.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                {sectionRanges.map((range, i) =>
                  finishedSections.includes(i) ? null : (
                    <button
                      key={range.subject}
                      type="button"
                      onClick={() => goToSection(i)}
                      className="btn btn-primary"
                    >
                      Start {practiceSubjectBySlug(range.subject)?.name ?? range.subject}
                    </button>
                  ),
                )}
              </div>
            </div>
          ) : // A question behind the view budget shows the
            // subscribe prompt even when its stem arrived by
            // prefetch: the prompt is what a free user must see
            // for an 11th question, never the prefetched stem.
            currentQuestion && viewPaywalledFor !== displayIndex ? (
            <div className="mt-4 flex flex-col gap-4 lg:flex-row lg:items-start">
            <aside
              aria-label="Question navigator"
              className="card p-4 sm:p-4 lg:order-2 lg:sticky lg:top-20 lg:w-60 lg:shrink-0"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-tg-blue-deep">
                  Questions{currentSubject ? ` — ${currentSubject.name}` : ""}
                </h2>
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
                {sectionAnswered[currentSectionIndex] ?? 0} of {currentSection.length} answered
                {currentSubject ? ` in ${currentSubject.name}` : ""}
              </p>
              {navOpen && (
                <>
                  <div className="mt-3 grid max-h-80 grid-cols-8 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-10 lg:grid-cols-5">
                    {navEntries.map((entry) => (
                      <button
                        key={entry.displayPosition}
                        type="button"
                        onClick={() => goToQuestion(entry.displayPosition)}
                        aria-label={`Go to question ${entry.displayNumber}${currentSubject ? ` in ${currentSubject.name}` : ""}`}
                        aria-current={entry.state === "current" ? "true" : undefined}
                        title={`Question ${entry.displayNumber}${currentSubject ? ` · ${currentSubject.name}` : ""}`}
                        className={`flex h-10 items-center justify-center rounded-lg border text-sm font-bold transition-colors ${
                          entry.state === "current"
                            ? "border-tg-blue bg-tg-blue text-white"
                            : entry.state === "answered"
                              ? "border-tg-blue bg-tg-mist text-tg-blue-deep"
                              : "border-slate-300 bg-white text-slate-700 hover:border-tg-blue"
                        }`}
                      >
                        {entry.displayNumber}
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

            <div className="min-w-0 flex-1 lg:order-1">
              <div ref={questionRef} className="card">
                <h2 className="text-lg font-extrabold tracking-tight text-tg-blue-deep">
                  Question {withinSection + 1}.
                </h2>
                <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {currentSubject?.name}
                  {currentQuestion.topic ? ` · ${currentQuestion.topic}` : ""}
                </p>
                <p className="mt-3 text-[15px] leading-relaxed" dir={directionFor(currentQuestion.question)}>
                  {currentQuestion.question}
                </p>
                <QuestionImage image={currentQuestion.image} />
                <div className="mt-4 space-y-2">
                  {currentQuestion.options.map((opt, oi) => (
                    <label
                      key={oi}
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3.5 text-sm transition-colors ${
                        answers[displayIndex] === oi
                          ? "border-tg-blue bg-tg-mist font-semibold shadow-[inset_0_0_0_1px_var(--tg-blue)]"
                          : "border-slate-300 hover:border-tg-blue"
                      }`}
                    >
                      <input
                        type="radio"
                        name={`q-${current}`}
                        checked={answers[displayIndex] === oi}
                        onChange={() => chooseAnswer(oi)}
                        className="mt-1 h-4 w-4 accent-tg-blue"
                      />
                      <div className="flex min-w-0 flex-1 gap-2">
                        <strong className="shrink-0">{String.fromCharCode(65 + oi)}.</strong>
                        <span className="min-w-0 flex-1" dir={directionFor(opt)}>
                          {opt}
                        </span>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setCurrent((c) => Math.max(currentSection.start, c - 1))}
                  disabled={withinSection === 0}
                  className="btn btn-secondary"
                >
                  ← Previous
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setCurrent((c) =>
                      Math.min(currentSection.start + currentSection.length - 1, c + 1),
                    )
                  }
                  disabled={withinSection >= currentSection.length - 1}
                  className="btn btn-primary"
                >
                  Next →
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (confirmSubmitSection) submitSection();
                  else setConfirmSubmitSection(true);
                }}
                className="btn btn-accent btn-block mt-3"
              >
                {confirmSubmitSection
                  ? "Tap again to submit"
                  : "Submit"}
              </button>
            </div>
          </div>
          ) : (
            <div className="card mt-4">
              <h2 className="text-lg font-extrabold tracking-tight text-tg-blue-deep">
                Question {withinSection + 1}.
              </h2>
              {viewPaywalledFor === displayIndex ? (
                <>
                  <p className="eyebrow mt-3">Full usage</p>
                  <p className="mt-3 text-sm leading-relaxed text-slate-600">
                    You have viewed your 10 free questions for this test. Subscribe for full
                    usage — {formatNaira(priceNgn)} per month — to see this question and the
                    rest of the test.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-3">
                    <Link
                      href={`/subscribe?next=${encodeURIComponent(returnUrl)}`}
                      className="btn btn-primary"
                    >
                      Subscribe for full usage — {formatNaira(priceNgn)}/month
                    </Link>
                    <button
                      type="button"
                      onClick={() => window.location.reload()}
                      className="btn btn-secondary"
                    >
                      I have subscribed — continue
                    </button>
                  </div>
                </>
              ) : loadError ? (
                <>
                  <p className="alert alert-warn mt-3">{loadError}</p>
                  <button
                    type="button"
                    onClick={() => setFetchAttempt((n) => n + 1)}
                    className="btn btn-primary mt-3"
                  >
                    Try loading the question again
                  </button>
                </>
              ) : (
                <p className="mt-3 text-sm text-slate-600">Loading question…</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
