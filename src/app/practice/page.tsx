import type { Metadata } from "next";
import Link from "next/link";
import ExamRoom from "@/components/ExamRoom";
import FreeTestLimitPrompt from "@/components/FreeTestLimitPrompt";
import LockedLink from "@/components/LockedLink";
import PracticeCountPicker from "@/components/PracticeCountPicker";
import { PRACTICE_SEO, pageMetadata } from "@/lib/seo";
import { PRACTICE_SUBJECTS, assemblePractice, practiceSubjectBySlug, storyPathForSubject, type SubjectSlug } from "@/lib/jamb";
import { getExamPin, getOrCreateExamPin, pinToShell } from "@/lib/examSession";
import { freeTestLimitReached } from "@/lib/freeTestLimit";
import { loadQuestionBank } from "@/lib/questions";
import { getCurrentUser } from "@/lib/auth";
import { hasActiveSubscription, getQuestionBatch } from "@/lib/subscription";
import { getMonthlyPriceNgn } from "@/lib/pricing";
import { topicListPath } from "@/lib/topics";

export const metadata: Metadata = pageMetadata(PRACTICE_SEO);

/**
 * Practice by subject: untimed by default, with a timed option
 * (2 minutes for every 3 questions). Practice is never
 * auto-submitted for leaving the page — that rule is for the
 * timed mock only. After picking a subject the student chooses
 * how many questions to attempt, from 1 up to everything the
 * subject has (see components/PracticeCountPicker); a session
 * uses the whole bank unless they pick fewer.
 */
export default async function PracticePage({
  searchParams,
}: {
  searchParams: Promise<{ subject?: string; timed?: string; count?: string }>;
}) {
  const params = await searchParams;
  // The test starts free: only an account is needed. Whether the
  // student is subscribed decides what happens after 10 answers —
  // the exam room shows the paywall then (see components/ExamRoom).
  const user = await getCurrentUser();
  if (!user) {
    // Public landing for signed-out visitors and crawlers: /practice
    // is in the sitemap, so it must return 200 indexable content
    // here instead of redirecting to the noindex sign-in page.
    // Features only — no prices or subscription mentions.
    const query = new URLSearchParams();
    if (params.subject) query.set("subject", params.subject);
    if (params.timed) query.set("timed", params.timed);
    if (params.count) query.set("count", params.count);
    const next = `/practice${query.size ? `?${query.toString()}` : ""}`;
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">Practise JAMB questions by subject</h1>
        </div>
        <div className="card mt-6">
          <p className="text-sm leading-relaxed text-slate-600">
            Practise real JAMB past questions by subject and by topic — Use of English,
            Mathematics, Physics, Chemistry, Biology, Economics, Government, Literature,
            Geography and more — timed or untimed, with answers and explanations after every
            question.
          </p>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Browse the <Link href="/subjects" className="font-semibold text-tg-blue-deep">26 JAMB subjects</Link>,
            take a <Link href="/mock" className="font-semibold text-tg-blue-deep">full JAMB mock exam</Link>,
            or try <Link href="/waec-past-questions" className="font-semibold text-tg-blue-deep">WAEC/GCE past questions</Link>.
          </p>
          <Link href={`/signin?next=${encodeURIComponent(next)}`} className="btn btn-primary mt-4">
            Sign in to start practising
          </Link>
        </div>
      </div>
    );
  }
  const userId = user.id;
  const subscribed = await hasActiveSubscription(userId);
  // The student's question set, from their subscription history:
  // the sets rotate continuously, one per subscription month —
  // Set 1 in month 1, Set 2 in month 2, Set 1 again in month 3,
  // and so on, automatically — there is no button anywhere.
  const batch = await getQuestionBatch(userId);
  const slug = params.subject ?? "";
  const subject = practiceSubjectBySlug(slug);

  // No subject picked yet — show the subject cards.
  if (!subject) {
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">Practise by subject</h1>
        </div>
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
          Pick a subject, choose how many questions to attempt, then practise timed or untimed —
          with answers and explanations. Nothing is saved anywhere.
        </p>
        <div className="mt-6 grid gap-3 sm:grid-cols-2 sm:gap-4">
          <div className="card">
            <p className="text-base font-black tracking-tight text-tg-ink">Flashcards</p>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              Quick revision by topic — pick a subject, pick a topic, flip through its
              cards.
            </p>
            <Link href="/flashcards" className="btn btn-primary btn-sm mt-4 w-full sm:w-auto">
              Open flashcards
            </Link>
          </div>
          <div className="card border-orange-100 bg-gradient-to-br from-orange-50 via-white to-sky-50">
            <p className="text-base font-black tracking-tight text-tg-ink">Offline packs</p>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              Download a pack while you have data, then keep practising when data runs out.
            </p>
            <Link href="/offline-packs" className="btn btn-primary btn-sm mt-4 w-full sm:w-auto">
              Open offline packs
            </Link>
          </div>
        </div>
        <div className="card mt-6">
          <p className="text-base font-black tracking-tight text-tg-ink">Fix my weak topics</p>
          <p className="mt-1 text-sm text-slate-600">
            Today&apos;s drill, built from your weakest topics and the questions
            you missed before.
          </p>
          <Link href="/practice/weak-topics" className="btn btn-primary btn-sm mt-3">
            See today&apos;s drill
          </Link>
        </div>
        <div className="mt-6 grid gap-3 sm:grid-cols-2 sm:gap-4">
          {PRACTICE_SUBJECTS.map((s) => {
            // The novel opens its story page first — students read
            // the story, then start the questions from there. Every
            // other subject starts its session straight away.
            const storyPath = storyPathForSubject(s.slug);
            return (
              <div key={s.slug} className="card transition hover:-translate-y-0.5 hover:border-sky-200 hover:shadow-[0_20px_42px_rgb(11_94_168/0.13)]">
                <p className="text-base font-black tracking-tight text-tg-ink">{s.name}</p>
                <div className="mt-4 flex flex-wrap gap-2 [&>a]:flex-1">
                  {storyPath ? (
                    <Link href={storyPath} className="btn btn-primary btn-sm">
                      Read the story
                    </Link>
                  ) : (
                    <Link href={`/practice?subject=${s.slug}`} className="btn btn-primary btn-sm">
                      Practise
                    </Link>
                  )}
                  <Link
                    href={topicListPath(s.slug as SubjectSlug)}
                    className="btn btn-secondary btn-sm"
                  >
                    Practise by topic
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const bank = await loadQuestionBank(subject.slug as SubjectSlug, batch);
  const timed = params.timed === "1";
  // How many questions the student chose to attempt (see
  // components/PracticeCountPicker). No count yet — show the
  // picker instead of starting: the student picks the number
  // first, then starts.
  const rawCount = Number(params.count);
  const chosenCount =
    Number.isInteger(rawCount) && rawCount >= 1 && rawCount <= bank.length ? rawCount : null;
  if (chosenCount === null) {
    // The novel's questions follow its story: offer the story
    // first here too, for a student who arrived by the direct
    // /practice?subject=wounds-to-wings link.
    const storyPath = storyPathForSubject(subject.slug);
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">{subject.name} practice</h1>
        </div>
        {storyPath && (
          <p className="mt-4 text-sm">
            <Link href={storyPath} className="font-bold text-tg-blue underline">
              Read the story first &rarr;
            </Link>
          </p>
        )}
        <div className="card mt-6">
          <PracticeCountPicker
            subjectSlug={subject.slug as SubjectSlug}
            subjectName={subject.name}
            total={bank.length}
            initialTimed={timed}
          />
        </div>
        <p className="mt-4 text-center text-xs text-slate-500">
          <Link href="/practice" className="font-bold text-tg-blue underline">
            Choose another subject
          </Link>
          {" · "}
          <Link
            href={topicListPath(subject.slug as SubjectSlug)}
            className="font-bold text-tg-blue underline"
          >
            Practise by topic
          </Link>
        </p>
      </div>
    );
  }
  // The questions are always mixed up — every student gets a
  // different order. There is no shuffle switch anywhere.
  const shuffle = true;
  const exam = assemblePractice(subject.slug as SubjectSlug, bank, {
    count: chosenCount,
    timed,
    shuffle,
  });
  // The identity of this test: the same subject, question count,
  // timing, shuffle and question set pick up the same saved
  // session, so a student who leaves to pay and comes back resumes
  // this exact session. The batch is part of the key so switching
  // sets mid-test cannot corrupt a session stored under the old set.
  const sessionKey = `practice:${subject.slug}:count=${chosenCount}:timed=${timed ? 1 : 0}:shuffle=${shuffle ? 1 : 0}:batch=${batch}`;
  // A session already pinned is a resume, not a new start — it
  // is never refused. A new session for an unpaid student is
  // refused once they have used their 5 free test starts (see
  // FREE_TEST_LIMIT in src/lib/freeTestLimit): the subscribe
  // prompt is shown instead of starting the session.
  // Subscribers are never refused.
  const existingPin = await getExamPin(userId, sessionKey);
  if (!existingPin && (await freeTestLimitReached(userId, subscribed))) {
    const returnUrl = `/practice?subject=${subject.slug}&count=${chosenCount}${timed ? "&timed=1" : ""}`;
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">{subject.name} practice</h1>
        </div>
        <FreeTestLimitPrompt returnUrl={returnUrl} priceNgn={getMonthlyPriceNgn()} />
      </div>
    );
  }
  // Pin the exam just assembled — its batch and its shuffled
  // order, recorded as ordered question ids (see
  // src/lib/examSession). A later visit to this session reuses
  // the pin instead of assembling again, so the student always
  // gets this exact session back. Only the shell reaches the
  // browser: the subject and the question ids, no stems — each
  // stem is fetched one at a time from the pinned exam while
  // the session runs (see GET /api/exam-questions). The answer
  // key never leaves the server, exactly as before.
  const pin = await getOrCreateExamPin(userId, sessionKey, exam, batch, undefined, subscribed, {
      // The current bank ids, so a stored pin pointing at
      // questions the bank no longer holds is replaced instead
      // of 404ing every stem fetch (see getOrCreateExamPin).
      validQuestionIds: {
        [subject.slug as SubjectSlug]: new Set(bank.map((q) => q.id)),
      },
    });
  if (!pin) {
    const returnUrl = `/practice?subject=${subject.slug}&count=${chosenCount}${timed ? "&timed=1" : ""}`;
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">{subject.name} practice</h1>
        </div>
        <FreeTestLimitPrompt returnUrl={returnUrl} priceNgn={getMonthlyPriceNgn()} />
      </div>
    );
  }
  const shell = pinToShell(pin);

  return (
    <div>
      <p className="alert alert-info mb-4">
        {subject.name} practice — {exam.questions.length} question
        {exam.questions.length === 1 ? "" : "s"}
        {timed
          ? `, timed — ${exam.durationMin} minutes (2 minutes for every 3 questions)`
          : ", untimed"}
        . Your answers are marked when you submit, with an explanation for each question.
      </p>
      <ExamRoom
        // Only the shell reaches the browser: the subject and
        // the question ids, no stems and no answers (see
        // src/lib/examDelivery). Each stem is fetched one at a
        // time from the pinned exam while the session runs, so
        // the whole subject never sits in the page data at once.
        shell={shell}
        shuffle={shuffle}
        autoSubmitOnLeave={false}
        persist
        subscribed={subscribed}
        sessionKey={sessionKey}
        priceNgn={getMonthlyPriceNgn()}
      />
      <p className="mt-4 text-center text-xs text-slate-500">
        <LockedLink href="/practice" className="font-bold text-tg-blue underline">
          Choose another subject
        </LockedLink>
        {" · "}
        <LockedLink
          href={`/practice?subject=${subject.slug}${timed ? "" : "&timed=1"}`}
          className="font-bold text-tg-blue underline"
        >
          {timed ? "Try it untimed" : "Try it timed"}
        </LockedLink>
      </p>
    </div>
  );
}
