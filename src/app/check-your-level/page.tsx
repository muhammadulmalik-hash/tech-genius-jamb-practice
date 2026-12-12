import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import FreeTestLimitPrompt from "@/components/FreeTestLimitPrompt";
import LevelCheckRoom, { ContinueLevelMock } from "@/components/LevelCheckRoom";
import { subjectBySlug, type SubjectSlug } from "@/lib/jamb";
import {
  getExamPin,
  getExamPinViewedCount,
  getOrCreateExamPin,
  pinToShell,
} from "@/lib/examSession";
import { freeTestLimitReached } from "@/lib/freeTestLimit";
import {
  assembleLevelMock,
  levelCheckVisibility,
  levelSessionKey,
} from "@/lib/levelCheck";
import { loadAllBanks } from "@/lib/questions";
import { requireUser } from "@/lib/gating";
import {
  getMockGroup,
  getQuestionBatch,
  hasActiveSubscription,
} from "@/lib/subscription";
import { getMonthlyPriceNgn } from "@/lib/pricing";

export const metadata: Metadata = {
  title: "Check your JAMB level | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * Check your JAMB level: the designed first 10 questions of a
 * real mock, a projected score range, the weakest topic named,
 * and the paywall framed as finishing this mock (see
 * src/lib/levelCheck).
 *
 * Visibility: ONLY non-subscribers see the hook. A subscriber
 * who has not started a level check is sent to the ordinary
 * mock; a subscriber who started one before paying continues
 * that same mock here, answers in place. A non-subscriber who
 * hit the paywall resumes at the paywall — never a fresh start.
 * Signed-in only: the pin, view budget and free-start count are
 * account-keyed (the no-account version is a separate build,
 * documented in PHASE2-MANIFEST.txt).
 */
export default async function CheckYourLevelPage({
  searchParams,
}: {
  searchParams: Promise<{ subjects?: string }>;
}) {
  const user = await requireUser("/check-your-level");
  const subscribed = await hasActiveSubscription(user.id);
  const params = await searchParams;
  const batch = await getQuestionBatch(user.id);
  const group = await getMockGroup(user.id);

  const saved = user.jambSubjects.filter(
    (s): s is SubjectSlug => s !== "english",
  );
  const chosen = (params.subjects ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(
      (s): s is SubjectSlug =>
        subjectBySlug(s) !== undefined && s !== "english",
    );
  const subjects =
    chosen.length === 3 && new Set(chosen).size === 3 ? chosen : saved;

  if (subjects.length !== 3 || new Set(subjects).size !== 3) {
    if (subscribed) redirect("/mock");
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">Check your JAMB level</h1>
        </div>
        <div className="card mt-6">
          <p className="text-sm leading-relaxed text-slate-600">
            Answer 10 designed questions from your 4 subjects and see your
            projected score and your weakest topic. First, pick your course so
            we know your subjects — Use of English plus 3 others.
          </p>
          <Link href="/onboarding" className="btn btn-primary mt-4">
            Pick my course
          </Link>
        </div>
      </div>
    );
  }

  const sessionKey = levelSessionKey(subjects, batch, group);
  const existingPin = await getExamPin(user.id, sessionKey);
  const viewedCount = existingPin
    ? ((await getExamPinViewedCount(user.id, sessionKey)) ?? 0)
    : 0;
  const visibility = levelCheckVisibility({
    subscribed,
    hasPin: existingPin !== null,
    viewedCount,
  });

  // Subscribers never see the hook. One who started the check
  // before paying continues that mock; one who never started
  // goes to the ordinary mock.
  if (visibility === "hidden-subscriber") {
    if (!existingPin) redirect("/mock");
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">Finish your mock</h1>
        </div>
        <p className="alert alert-info mb-4 mt-4">
          Your level-check answers are in. This is the same mock — continue
          from question 11 and see your real score out of 400.
        </p>
        <ContinueLevelMock
          shell={pinToShell(existingPin)}
          sessionKey={sessionKey}
          priceNgn={getMonthlyPriceNgn()}
        />
      </div>
    );
  }

  const banks = await loadAllBanks(batch);
  const missing = subjects.filter((s) => (banks[s]?.length ?? 0) === 0);
  if (missing.length > 0 && !existingPin) {
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">Check your JAMB level</h1>
        </div>
        <div className="card mt-6">
          <p className="alert alert-warn">
            {missing.map((s) => subjectBySlug(s)?.name ?? s).join(", ")} in
            your JAMB combination{" "}
            {missing.length === 1 ? "has" : "have"} no practice questions yet.
            Pick a replacement subject for your mock first.
          </p>
          <Link href="/mock?pick=1" className="btn btn-primary mt-4">
            Choose subjects
          </Link>
        </div>
      </div>
    );
  }

  // A new level check is a new test start: an unpaid student who
  // has used their 5 free starts is refused before anything is
  // pinned, exactly like a new mock. Resuming a pinned check is
  // never refused.
  if (!existingPin && (await freeTestLimitReached(user.id, subscribed))) {
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">Check your JAMB level</h1>
        </div>
        <FreeTestLimitPrompt
          returnUrl="/check-your-level"
          priceNgn={getMonthlyPriceNgn()}
        />
      </div>
    );
  }

  // A pinned check resumes from its pin. Re-assembly (which
  // also lets a stale pin heal) only runs when every bank is
  // present — a bank going missing must never block a resume.
  const pin =
    missing.length > 0 && existingPin
      ? existingPin
      : await getOrCreateExamPin(
          user.id,
          sessionKey,
          assembleLevelMock(subjects, banks, Math.random, group).exam,
          batch,
          undefined,
          subscribed,
          {
            validQuestionIds: Object.fromEntries(
              Object.entries(banks).map(([slug, questions]) => [
                slug,
                new Set(questions.map((q) => q.id)),
              ]),
            ),
          },
        );
  if (!pin) {
    return (
      <div>
        <div className="page-heading-panel">
          <h1 className="page-title">Check your JAMB level</h1>
        </div>
        <FreeTestLimitPrompt
          returnUrl="/check-your-level"
          priceNgn={getMonthlyPriceNgn()}
        />
      </div>
    );
  }

  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Check your JAMB level</h1>
      </div>
      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
        10 designed questions from Use of English and your 3 subjects — the
        first 10 of a full mock. Answer them to see your projected score and
        your weakest topic.
      </p>
      <LevelCheckRoom
        shell={pinToShell(pin)}
        sessionKey={sessionKey}
        priceNgn={getMonthlyPriceNgn()}
        startAtPaywall={visibility === "resume-paywall"}
      />
    </div>
  );
}
