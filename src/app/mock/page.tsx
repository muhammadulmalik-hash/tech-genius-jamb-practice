import type { Metadata } from "next";
import Link from "next/link";
import ExamRoom from "@/components/ExamRoom";
import FreeTestLimitPrompt from "@/components/FreeTestLimitPrompt";
import LockedLink from "@/components/LockedLink";
import MockPicker from "@/components/MockPicker";
import { MOCK_SEO, pageMetadata } from "@/lib/seo";
import { MOCK_QUESTION_COUNT, assembleMockAvailable, subjectBySlug, type SubjectSlug } from "@/lib/jamb";
import { getExamPin, getOrCreateExamPin, pinToShell } from "@/lib/examSession";
import { freeTestLimitReached } from "@/lib/freeTestLimit";
import { loadAllBanks } from "@/lib/questions";
import { getCurrentUser } from "@/lib/auth";
import { hasActiveSubscription, getQuestionBatch, getMockGroup } from "@/lib/subscription";
import { getMonthlyPriceNgn } from "@/lib/pricing";

export const metadata: Metadata = pageMetadata(MOCK_SEO);

export default async function MockPage({
  searchParams,
}: {
  searchParams: Promise<{ subjects?: string; pick?: string }>;
}) {
  // The test starts free: only an account is needed. Whether the
  // student is subscribed decides what happens after 10 answers —
  // the exam room shows the paywall then (see components/ExamRoom).
  const params = await searchParams;
  const user = await getCurrentUser();
  if (!user) {
    // Public landing for signed-out visitors and crawlers: /mock is
    // in the sitemap, so it must return 200 indexable content here
    // instead of redirecting to the noindex sign-in page. Features
    // only — no prices or subscription mentions.
    const query = new URLSearchParams();
    if (params.subjects) query.set("subjects", params.subjects);
    if (params.pick) query.set("pick", params.pick);
    const next = `/mock${query.size ? `?${query.toString()}` : ""}`;
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">JAMB mock exam</h1>
        </div>
        <div className="card mt-6">
          <p className="text-sm leading-relaxed text-slate-600">
            Take a full JAMB mock exam with real JAMB past questions: Use of English plus any
            3 subjects, 180 questions in 2 hours, scored out of 400 — like the real JAMB. Your
            answers are marked instantly, with explanations and a score card you can share.
          </p>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Browse the <Link href="/subjects" className="font-semibold text-tg-blue-deep">26 JAMB subjects</Link>,
            practise <Link href="/practice" className="font-semibold text-tg-blue-deep">by subject and topic</Link>,
            or try <Link href="/waec-past-questions" className="font-semibold text-tg-blue-deep">WAEC/GCE past questions</Link>.
          </p>
          <Link href={`/signin?next=${encodeURIComponent(next)}`} className="btn btn-primary mt-4">
            Sign in to start your mock
          </Link>
        </div>
      </div>
    );
  }
  const subscribed = await hasActiveSubscription(user.id);
  // The student's question set, from their subscription history:
  // the sets rotate continuously, one per subscription month —
  // Set 1 in month 1, Set 2 in month 2, Set 1 again in month 3,
  // and so on, automatically — there is no button anywhere.
  const batch = await getQuestionBatch(user.id);
  // Which group of the set this mock draws from: the groups cycle
  // 1..7 with every finished mock (see getMockGroup) — the set
  // rotation above stays exactly as it is; groups apply within the
  // current set. A bank with no groups yet draws from the whole
  // set, exactly as before.
  const group = await getMockGroup(user.id);
  const banks = await loadAllBanks(batch);

  // ?pick=1 shows the subject picker even when the student already
  // has subjects saved (the "choose different subjects" link).
  if (params.pick === "1") {
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">JAMB mock exam</h1>
        </div>
        <div className="card mt-6">
          <p className="text-sm text-slate-600">
            Use of English plus any 3 subjects, 180 questions in 2 hours, scored out of 400 — like the
            real JAMB.
          </p>
          <div className="mt-4">
            <MockPicker />
          </div>
        </div>
      </div>
    );
  }

  // The student's own subjects come first: the JAMB combination
  // auto-selected from their course. A ?subjects=
  // choice in the address overrides them for this mock.
  const saved = user.jambSubjects.filter((s): s is SubjectSlug => s !== "english");
  const chosen = (params.subjects ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is SubjectSlug => subjectBySlug(s) !== undefined && s !== "english");
  const subjects = chosen.length === 3 && new Set(chosen).size === 3 ? chosen : saved;
  // The questions are always mixed up — every student gets a
  // different order. There is no shuffle switch anywhere.
  const shuffle = true;

  // No subjects yet — send the student to onboarding to pick their
  // course (or pick subjects manually there).
  if (subjects.length !== 3 || new Set(subjects).size !== 3) {
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">JAMB mock exam</h1>
        </div>
        <div className="card mt-6">
          <p className="text-sm leading-relaxed text-slate-600">
            Your JAMB subjects are not set yet. Pick your course and we will auto-select them —
            or pick your subjects manually.
          </p>
          <Link href="/onboarding" className="btn btn-primary mt-4">
            Pick my course
          </Link>
        </div>
      </div>
    );
  }

  // A saved subject with no question bank yet cannot be sat — the
  // student picks a replacement instead of meeting a dead end.
  const missing = subjects.filter((s) => (banks[s]?.length ?? 0) === 0);
  if (missing.length > 0) {
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">JAMB mock exam</h1>
        </div>
        <div className="card mt-6">
          <p className="alert alert-warn">
            {missing.map((s) => subjectBySlug(s)?.name ?? s).join(", ")} in your JAMB combination{" "}
            {missing.length === 1 ? "has" : "have"} no practice questions yet. Pick a replacement
            subject below for this mock.
          </p>
          <div className="mt-4">
            <MockPicker />
          </div>
        </div>
      </div>
    );
  }

  const exam = assembleMockAvailable(subjects, banks, shuffle, Math.random, group);
  const full = exam.questions.length === MOCK_QUESTION_COUNT;
  // The identity of this test: the same subjects, shuffle, question
  // set and group pick up the same saved session, so a student who
  // leaves to pay and comes back resumes this exact test. The batch
  // and group are part of the key so switching sets — or moving on
  // to the next group — mid-test cannot corrupt a session stored
  // under the old set or group.
  const sessionKey = `mock:${subjects.join(",")}:shuffle=${shuffle ? 1 : 0}:batch=${batch}:group=${group}`;
  // A test already pinned is a resume, not a new start — it is
  // never refused. A new test for an unpaid student is refused
  // once they have used their 5 free test starts (see
  // FREE_TEST_LIMIT in src/lib/freeTestLimit): the subscribe
  // prompt is shown instead of starting the test. Subscribers
  // are never refused.
  const existingPin = await getExamPin(user.id, sessionKey);
  if (!existingPin && (await freeTestLimitReached(user.id, subscribed))) {
    const returnUrl =
      chosen.length === 3 ? `/mock?subjects=${chosen.join(",")}` : "/mock";
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">JAMB mock exam</h1>
        </div>
        <FreeTestLimitPrompt returnUrl={returnUrl} priceNgn={getMonthlyPriceNgn()} />
      </div>
    );
  }
  // Pin the exam just assembled — its batch, its group and its
  // shuffled order, recorded as ordered question ids (see
  // src/lib/examSession). A later visit to this test reuses the
  // pin instead of assembling again, so the student always gets
  // this exact exam back. Only the shell reaches the browser:
  // the subjects and the question ids, no stems — each stem is
  // fetched one at a time from the pinned exam while the test
  // runs (see GET /api/exam-questions). The answer key never
  // leaves the server, exactly as before.
  const pin = await getOrCreateExamPin(user.id, sessionKey, exam, batch, undefined, subscribed, {
      // The current bank ids, so a stored pin pointing at
      // questions the bank no longer holds is replaced instead
      // of 404ing every stem fetch (see getOrCreateExamPin).
      validQuestionIds: Object.fromEntries(
        Object.entries(banks).map(([slug, questions]) => [
          slug,
          new Set(questions.map((q) => q.id)),
        ]),
      ),
    });
  if (!pin) {
    // The atomic free-start guard refused this start (parallel
    // starts raced past the page check above).
    const returnUrl =
      chosen.length === 3 ? `/mock?subjects=${chosen.join(",")}` : "/mock";
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">JAMB mock exam</h1>
        </div>
        <FreeTestLimitPrompt returnUrl={returnUrl} priceNgn={getMonthlyPriceNgn()} />
      </div>
    );
  }
  const shell = pinToShell(pin);

  return (
    <div>
      {!full && (
        <p className="alert alert-info mb-4">
          The question bank is still growing: this mock has {exam.questions.length} of the full{" "}
          {MOCK_QUESTION_COUNT} questions. It is scored the same way — each subject out of 100,
          total out of 400 — and becomes the full mock automatically as the bank fills.
        </p>
      )}
      <ExamRoom
        // Only the shell reaches the browser: the subjects and
        // the question ids, no stems and no answers (see
        // src/lib/examDelivery). Each stem is fetched one at a
        // time from the pinned exam while the test runs, so the
        // whole mock never sits in the page data at once.
        shell={shell}
        shuffle={shuffle}
        autoSubmitOnLeave
        persist
        subscribed={subscribed}
        sessionKey={sessionKey}
        priceNgn={getMonthlyPriceNgn()}
      />
      <p className="mt-4 text-center text-xs text-slate-500">
        Your subjects: {subjects.map((s) => subjectBySlug(s)?.name ?? s).join(" · ")}.{" "}
        <LockedLink href="/mock?pick=1" className="font-bold text-tg-blue underline">
          Choose different subjects
        </LockedLink>
        {" · "}
        <LockedLink href="/onboarding" className="font-bold text-tg-blue underline">
          Change my course
        </LockedLink>
      </p>
    </div>
  );
}
