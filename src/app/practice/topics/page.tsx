import type { Metadata } from "next";
import Link from "next/link";
import ExamRoom from "@/components/ExamRoom";
import FreeTestLimitPrompt from "@/components/FreeTestLimitPrompt";
import LockedLink from "@/components/LockedLink";
import {
  PRACTICE_SUBJECTS,
  practiceSubjectBySlug,
  storyPathForSubject,
  type SubjectSlug,
} from "@/lib/jamb";
import { getExamPin, getOrCreateExamPin, pinToShell } from "@/lib/examSession";
import { freeTestLimitReached } from "@/lib/freeTestLimit";
import { loadQuestionBank } from "@/lib/questions";
import { requireUser } from "@/lib/gating";
import { hasActiveSubscription, getQuestionBatch } from "@/lib/subscription";
import { getMonthlyPriceNgn } from "@/lib/pricing";
import {
  assembleTopicPractice,
  questionsForTopic,
  topicDrillCount,
  topicDrillPath,
  topicListPath,
  topicSessionKey,
  topicSummaries,
} from "@/lib/topics";

export const metadata: Metadata = {
  title: "Practise by topic | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * Practice by topic: subject → the subject's topics → straight into an untimed drill on one topic, in the same
 * exam room as practice by subject (see src/lib/topics). The
 * bank carries topic tags but no year tags, so this is by
 * topic only. A drill is a new test start and counts towards
 * the free-test limit exactly like a subject practice session;
 * inside it, the 10 free answers and the view budget apply
 * unchanged. Answers and explanations come on submit, in the
 * results review — never before.
 */
export default async function TopicPracticePage({
  searchParams,
}: {
  searchParams: Promise<{ subject?: string; topic?: string; count?: string }>;
}) {
  const params = await searchParams;
  // The test starts free: only an account is needed, exactly
  // like practice by subject.
  const { id: userId } = await requireUser("/practice/topics");
  const subscribed = await hasActiveSubscription(userId);
  // The student's question set: topic counts and drills come
  // from the set they are currently on, like every practice
  // session (see getQuestionBatch).
  const batch = await getQuestionBatch(userId);
  const subject = practiceSubjectBySlug(params.subject ?? "");

  // No subject picked yet — show the subject cards.
  if (!subject) {
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">Practise by topic</h1>
        </div>
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
          Pick a subject, then pick one topic to drill — untimed, with answers and
          explanations when you submit. For Wounds to Wings, the topics are its chapters.
        </p>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {PRACTICE_SUBJECTS.map((s) => (
            <div key={s.slug} className="card">
              <p className="font-bold text-tg-blue-deep">{s.name}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link href={topicListPath(s.slug)} className="btn btn-primary btn-sm">
                  See topics
                </Link>
              </div>
            </div>
          ))}
        </div>
        <p className="mt-4 text-center text-xs text-slate-500">
          <Link href="/practice" className="font-bold text-tg-blue underline">
            Practise by subject instead
          </Link>
        </p>
      </div>
    );
  }

  const slug = subject.slug as SubjectSlug;
  const bank = await loadQuestionBank(slug, batch);
  const topic = params.topic ?? "";
  const topicBank = topic ? questionsForTopic(bank, topic) : [];

  // Subject picked, no (valid) topic yet — show the topic list
  // with question counts. A topic this set does not carry (a
  // hand-typed address, or a topic from the other set) falls
  // back to the list rather than failing.
  if (topicBank.length === 0) {
    const summaries = topicSummaries(bank);
    const storyPath = storyPathForSubject(subject.slug);
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">{subject.name} topics</h1>
        </div>
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
          Pick a topic to drill it on its own — untimed, with answers and explanations when
          you submit.
        </p>
        {storyPath && (
          <p className="mt-4 text-sm">
            <Link href={storyPath} className="font-bold text-tg-blue underline">
              Read the story first &rarr;
            </Link>
          </p>
        )}
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {summaries.map(({ topic: name }) => (
            <div key={name} className="card">
              <p className="font-bold text-tg-blue-deep">{name}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link href={topicDrillPath(slug, name)} className="btn btn-primary btn-sm">
                  Practise this topic
                </Link>
              </div>
            </div>
          ))}
        </div>
        <p className="mt-4 text-center text-xs text-slate-500">
          <Link href="/practice/topics" className="font-bold text-tg-blue underline">
            Choose another subject
          </Link>
          {" · "}
          <Link
            href={`/practice?subject=${subject.slug}`}
            className="font-bold text-tg-blue underline"
          >
            Practise the whole subject
          </Link>
        </p>
      </div>
    );
  }

  // Topic picked — straight into the exam room. There is no
  // drill-size chooser: the drill defaults to every question
  // on the topic. A count in the address (an older link, or
  // returning from the subscribe prompt) still resumes that
  // exact drill size.
  const chosenCount = topicDrillCount(topicBank.length, params.count);

  // The drill itself: the existing practice flow filtered to
  // this topic — always shuffled, always untimed, never
  // auto-submitted for leaving the page.
  const exam = assembleTopicPractice(slug, bank, topic, {
    count: chosenCount,
    shuffle: true,
  });
  // The drill's own identity (see topicSessionKey): the same
  // subject, topic, count and set resume the same saved
  // session, so a student who leaves to pay and comes back
  // resumes this exact drill.
  const sessionKey = topicSessionKey(slug, topic, chosenCount, batch);
  // A session already pinned is a resume, not a new start — it
  // is never refused. A new drill for an unpaid student is
  // refused once they have used their 5 free test starts (see
  // FREE_TEST_LIMIT in src/lib/freeTestLimit), exactly like a
  // new subject practice session. Subscribers are never
  // refused.
  const existingPin = await getExamPin(userId, sessionKey);
  if (!existingPin && (await freeTestLimitReached(userId, subscribed))) {
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">{topic}</h1>
        </div>
        <FreeTestLimitPrompt
          returnUrl={topicDrillPath(slug, topic, chosenCount)}
          priceNgn={getMonthlyPriceNgn()}
        />
      </div>
    );
  }
  // Pin the drill just assembled, exactly like practice by
  // subject: only the shell (ids, no stems) reaches the
  // browser, each stem is fetched from the pinned exam, and
  // the answer key never leaves the server. The pin write
  // re-checks the free-test limit atomically for an unpaid
  // student, so parallel starts cannot slip past it.
  const pin = await getOrCreateExamPin(userId, sessionKey, exam, batch, undefined, subscribed, {
    validQuestionIds: {
      [slug]: new Set(bank.map((q) => q.id)),
    },
  });
  if (!pin) {
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">{topic}</h1>
        </div>
        <FreeTestLimitPrompt
          returnUrl={topicDrillPath(slug, topic, chosenCount)}
          priceNgn={getMonthlyPriceNgn()}
        />
      </div>
    );
  }
  const shell = pinToShell(pin);

  return (
    <div>
      <p className="alert alert-info mb-4">
        {subject.name} — {topic}: {exam.questions.length} question
        {exam.questions.length === 1 ? "" : "s"}, untimed. Your answers are marked when you
        submit, with an explanation for each question.
      </p>
      <ExamRoom
        shell={shell}
        shuffle
        autoSubmitOnLeave={false}
        persist
        subscribed={subscribed}
        sessionKey={sessionKey}
        priceNgn={getMonthlyPriceNgn()}
      />
      <p className="mt-4 text-center text-xs text-slate-500">
        <LockedLink href={topicListPath(slug)} className="font-bold text-tg-blue underline">
          Choose another topic
        </LockedLink>
        {" · "}
        <LockedLink href="/practice/topics" className="font-bold text-tg-blue underline">
          Choose another subject
        </LockedLink>
      </p>
    </div>
  );
}
