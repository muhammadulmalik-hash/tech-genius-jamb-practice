import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import WaecExamRoom from "@/components/WaecExamRoom";
import FreeTestLimitPrompt from "@/components/FreeTestLimitPrompt";
import { requireUser } from "@/lib/gating";
import { getMonthlyPriceNgn } from "@/lib/pricing";
import { hasActiveSubscription } from "@/lib/subscription";
import { loadWaecPaper } from "@/lib/waec";
import {
  getOrCreateWaecSession,
  getWaecSession,
  getWaecStoredState,
  shuffleWaecQuestionIds,
  waecFreeTestLimitReached,
  waecSessionKey,
} from "@/lib/waecSession";

export const metadata: Metadata = {
  title: "WAEC / GCE Past Questions | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * One WAEC paper as a practice test.
 *
 * The student takes the WHOLE paper as it is — every usable
 * question in it (50 for most papers, 80 for English, 60 for
 * the language papers). There is no number-of-questions choice
 * anywhere in this flow: no picker, no count, no "how many".
 * Before the test starts, the student chooses Timed or
 * Untimed — that is the only choice. A timed test counts down
 * from the paper's duration (2 minutes for every 3 questions,
 * the practice-by-subject rule — see practiceDurationMin in
 * src/lib/jamb) and submits itself at zero; an untimed test
 * has no timer and never auto-submits.
 *
 * The flow, in order:
 *
 * 1. A test already pinned is a resume, not a new start — the
 *    stored pin wins, so the shuffled order, the timed choice
 *    and the deadline never change mid-test, and resuming
 *    never counts towards the free-test limit.
 * 2. A new test for an unpaid student is refused once they
 *    have used their 5 free WAEC test starts (see
 *    WAEC_FREE_TEST_LIMIT in src/lib/waecSession): the
 *    subscribe prompt is shown instead of starting the test.
 *    Subscribers are never refused. The limit is WAEC-only —
 *    it never reads the JAMB free-start count.
 * 3. Otherwise the student picks Timed or Untimed (?timed=1
 *    or ?timed=0). Picking one pins the test: the paper's
 *    usable question ids, shuffled once, with the timed choice
 *    and — for a timed test — a fixed deadline (start + the
 *    paper's duration). The choice screen itself pins nothing
 *    and counts nothing: backing out of it costs no free start.
 * 4. The room receives only the pinned test's question ids,
 *    in shuffled order — no stems at page load. Each stem is
 *    fetched one at a time from GET /api/waec/questions while
 *    the test runs, so a non-subscriber's browser never
 *    receives a question beyond the free 10. The correct
 *    letters and the solutions never reach the room: scoring
 *    happens server-side after submit.
 * 5. The student's picked answers so far — and the question
 *    they were on — are stored on the pin (see `answers` on
 *    WaecSession, saved by the room through POST
 *    /api/waec/answers) and passed back as the room's starting
 *    answers and starting question: a refresh resumes the picks
 *    and the position instead of starting over, while the
 *    pinned order, mode and deadline stay fixed. Restoring
 *    answers never shows a stem — stems still come only from
 *    GET /api/waec/questions, under the view budget — and a
 *    restored position on a paywalled question shows the
 *    subscribe prompt there.
 */
export default async function WaecTestPage({
  params,
  searchParams,
}: {
  params: Promise<{ subject: string; year: string }>;
  searchParams?: Promise<{ timed?: string }>;
}) {
  const { subject, year: rawYear } = await params;
  const year = Number(rawYear);
  const next = `/waec/${subject}/${rawYear}`;
  const user = await requireUser(next);
  if (!Number.isInteger(year)) notFound();
  const paper = await loadWaecPaper(subject, year);
  if (!paper) notFound();
  const subscribed = await hasActiveSubscription(user.id);
  const sessionKey = waecSessionKey(subject, year);
  // A test already pinned is a resume, not a new start — it is
  // never refused, and it never counts towards the limit.
  const existingPin = await getWaecSession(user.id, sessionKey);
  if (!existingPin && (await waecFreeTestLimitReached(user.id, subscribed))) {
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">{paper.paper}</h1>
        </div>
        <FreeTestLimitPrompt returnUrl={next} priceNgn={getMonthlyPriceNgn()} />
      </div>
    );
  }
  if (!existingPin) {
    const timedRaw = (await searchParams)?.timed;
    // No timed choice yet: show the choice. This pins nothing
    // and counts nothing — the test only starts when the
    // student picks one.
    if (timedRaw !== "1" && timedRaw !== "0") {
      return (
        <div>
          <div className="page-heading-panel">
            <h1 className="page-title">{paper.paper}</h1>
          </div>
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
            You take the whole paper — {paper.questions.length} questions.
          </p>
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <div className="card">
              <p className="font-bold text-tg-blue-deep">Timed — {paper.durationMin} minutes</p>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                A countdown runs while you answer, and the test submits itself when the time
                runs out.
              </p>
              <Link
                href={`${next}?timed=1`}
                className="btn btn-primary mt-4"
              >
                Start timed — {paper.durationMin} minutes
              </Link>
            </div>
            <div className="card">
              <p className="font-bold text-tg-blue-deep">Untimed — no time limit</p>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Take as long as you need. The test never submits itself.
              </p>
              <Link href={`${next}?timed=0`} className="btn btn-primary mt-4">
                Start untimed
              </Link>
            </div>
          </div>
        </div>
      );
    }
    // Pin the test just chosen — its shuffled order, its timed
    // choice and its deadline, recorded as ordered question ids
    // (see src/lib/waecSession). A later visit to this paper
    // reuses the pin instead of shuffling again, so the student
    // always gets this exact test back. Only the ids reach the
    // browser: each stem is fetched one at a time from the
    // pinned test while it runs (see GET /api/waec/questions).
    // The answer key never leaves the server, exactly as before.
    const pin = await getOrCreateWaecSession(
      user.id,
      sessionKey,
      subject,
      year,
      shuffleWaecQuestionIds(paper.questions.map((q) => q.id)),
      timedRaw === "1",
      paper.durationMin,
      undefined,
      subscribed,
    );
    if (!pin) {
      return (
        <div>
          <div className="page-heading-panel">
            <h1 className="page-title">{paper.paper}</h1>
          </div>
          <FreeTestLimitPrompt returnUrl={next} priceNgn={getMonthlyPriceNgn()} />
        </div>
      );
    }
    const stored = await getWaecStoredState(user.id, pin.sessionKey, pin.questionIds);
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">{paper.paper}</h1>
        </div>
        <div className="mt-4">
          <WaecExamRoom
            title={paper.paper}
            subject={paper.subjectSlug}
            year={paper.year}
            sessionKey={pin.sessionKey}
            questionIds={pin.questionIds}
            timed={pin.timed}
            deadlineMs={pin.deadline ? pin.deadline.getTime() : null}
            durationMin={pin.durationMin}
            initialAnswers={stored.answers}
            initialCurrent={stored.current}
            subscribed={subscribed}
          />
        </div>
      </div>
    );
  }
  const stored = await getWaecStoredState(
    user.id,
    existingPin.sessionKey,
    existingPin.questionIds,
  );
  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">{paper.paper}</h1>
      </div>
      <div className="mt-4">
        <WaecExamRoom
          title={paper.paper}
          subject={paper.subjectSlug}
          year={paper.year}
          sessionKey={existingPin.sessionKey}
          questionIds={existingPin.questionIds}
          timed={existingPin.timed}
          deadlineMs={existingPin.deadline ? existingPin.deadline.getTime() : null}
          durationMin={existingPin.durationMin}
          initialAnswers={stored.answers}
          initialCurrent={stored.current}
          subscribed={subscribed}
        />
      </div>
    </div>
  );
}
