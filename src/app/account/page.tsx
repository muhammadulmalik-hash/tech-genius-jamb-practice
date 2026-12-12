import type { Metadata } from "next";
import Link from "next/link";
import SignOutButton from "@/components/SignOutButton";
import TodayCard from "@/components/TodayCard";
import LevelCheckCard from "@/components/LevelCheckCard";
import ClearSessionsButton from "@/components/ClearSessionsButton";
import RetryMistakesButton from "@/components/RetryMistakesButton";
import UtmeCountdown from "@/components/UtmeCountdown";
import StreakCard from "@/components/StreakCard";
import ParentLinkManager from "@/components/ParentLinkManager";
import { computeStreak } from "@/lib/streak";
import { sessionsFromAttempts } from "@/lib/progressSummary";
import { loadProgressInputs } from "@/lib/progressData";
import { listParentLinks } from "@/lib/parentLink";
import { requireUser } from "@/lib/gating";
import { prisma } from "@/lib/prisma";
import { getLatestSubscription } from "@/lib/subscription";
import { formatNaira, getMonthlyPriceNgn } from "@/lib/pricing";
import { practiceSubjectBySlug, subjectBySlug } from "@/lib/jamb";

export const metadata: Metadata = {
  title: "My Account | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

export default async function AccountPage() {
  const user = await requireUser("/account");
  const latest = await getLatestSubscription(user.id);
  const active = latest && latest.endsAt > new Date() ? latest : null;
  const attempts = prisma
    ? await prisma.attempt.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        take: 20,
      })
    : [];

  // Streak (Phase 2, §2.7): every attempt plus drill/card/WAEC
  // activity — the recent-20 list above is not the whole history,
  // so the streak loads its own inputs.
  const progressInputs = (await loadProgressInputs([user.id])).get(user.id);
  const streak = computeStreak(
    [
      ...sessionsFromAttempts(progressInputs?.attempts ?? []),
      ...(progressInputs?.extraSessions ?? []),
    ],
    new Date(),
  );

  const parentLinks = (await listParentLinks(user.id)).map((l) => ({
    id: l.id,
    label: l.label,
    expiresAt: l.expiresAt.toISOString(),
    revokedAt: l.revokedAt?.toISOString() ?? null,
    createdAt: l.createdAt.toISOString(),
  }));

  // Per-subject averages across all attempts: correct / total per subject.
  const perSubject = new Map<string, { correct: number; total: number; sessions: number }>();
  for (const a of attempts) {
    const breakdown = a.breakdown as { subject: string; correct: number; total: number; score: number }[];
    for (const s of breakdown) {
      const cur = perSubject.get(s.subject) ?? { correct: 0, total: 0, sessions: 0 };
      cur.correct += s.correct;
      cur.total += s.total;
      cur.sessions += 1;
      perSubject.set(s.subject, cur);
    }
  }

  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">My account</h1>
      </div>

      <UtmeCountdown nowIso={new Date().toISOString()} />

      <StreakCard streak={streak} />

      <div className="card mt-6">
        <p className="text-lg font-extrabold text-tg-blue-deep">{user.name}</p>
        <p className="text-sm text-slate-600">{user.email}</p>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Aspiring course
            </dt>
            <dd className="font-bold">{user.course ?? "Not set yet"}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              JAMB subjects
            </dt>
            <dd className="font-bold">
              {user.jambSubjects.length > 0
                ? user.jambSubjects.map((s) => subjectBySlug(s)?.name ?? s).join(" · ")
                : "Not set yet"}
            </dd>
          </div>
        </dl>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link href="/onboarding" className="btn btn-secondary">
            {user.course && user.jambSubjects.length > 0
              ? "Change course & subjects"
              : "Select course & subjects"}
          </Link>
          <Link href="/syllabus" className="btn btn-secondary">
            Syllabus mastery map
          </Link>
          <Link href="/forecast" className="btn btn-secondary">
            Score forecaster
          </Link>
          <Link href="/cards" className="btn btn-secondary">
            Mistake cards
          </Link>
          <Link href="/flashcards" className="btn btn-secondary">
            Flashcards
          </Link>
          <SignOutButton />
        </div>
      </div>

      <TodayCard user={user} />

      {/* The level-check hook is for non-subscribers only. */}
      {!active && <LevelCheckCard signedIn />}

      <div className="card mt-6">
        <h2 className="section-title">Subscription</h2>
        {active ? (
          <>
            <p className="alert alert-ok mt-3">
              Active until{" "}
              {active.endsAt.toLocaleDateString("en-GB", {
                day: "numeric",
                month: "long",
                year: "numeric",
              })}
              .
            </p>
            <p className="mt-3 text-sm text-slate-600">
              Full usage is on — answer every question in every mock exam and practice session.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link href="/mock" className="btn btn-primary">
                Take a mock exam
              </Link>
              <Link href="/subscribe" className="btn btn-secondary">
                Extend subscription
              </Link>
            </div>
          </>
        ) : latest ? (
          <>
            <p className="alert alert-warn mt-3">
              Your subscription ended on{" "}
              {latest.endsAt.toLocaleDateString("en-GB", {
                day: "numeric",
                month: "long",
                year: "numeric",
              })}
              .
            </p>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              You still get 10 free answers on each new test. Renew for full usage — unlimited
              questions on every mock exam and practice session — for{" "}
              {formatNaira(getMonthlyPriceNgn())} per month.
            </p>
            <Link href="/subscribe" className="btn btn-primary mt-4">
              Renew subscription — {formatNaira(getMonthlyPriceNgn())} per month
            </Link>
          </>
        ) : (
          <>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Every test starts with 10 free answers. Subscribe for full usage — unlimited
              questions on every mock exam and practice session — for{" "}
              {formatNaira(getMonthlyPriceNgn())} per month.
            </p>
            <Link href="/subscribe" className="btn btn-primary mt-4">
              Subscribe for full usage — {formatNaira(getMonthlyPriceNgn())} per month
            </Link>
          </>
        )}
      </div>

      {perSubject.size > 0 && (
        <div className="card mt-6">
          <h2 className="section-title">Your subjects, so far</h2>
          <div className="mt-4 space-y-3">
            {[...perSubject.entries()].map(([slug, stats]) => {
              const pct = stats.total > 0 ? Math.round((stats.correct / stats.total) * 100) : 0;
              return (
                <div key={slug}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                    <span className="font-bold text-tg-blue-deep">
                      {practiceSubjectBySlug(slug)?.name ?? slug}
                    </span>
                    <span className="font-semibold text-slate-600">
                      {stats.correct}/{stats.total} correct ({pct}%) · {stats.sessions} session
                      {stats.sessions === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-tg-blue" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="card mt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="section-title">Recent sessions</h2>
          {attempts.length > 0 && <ClearSessionsButton />}
        </div>
        {attempts.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">
            No sessions yet. Take a mock exam or practise a subject and your scores will show up
            here.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {attempts.map((a) => (
              <li
                key={a.id}
                className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm"
              >
                <span>
                  <strong className="text-tg-blue-deep">{a.title}</strong>{" "}
                  <span className="text-slate-500">
                    · {a.mode === "mock" ? "Mock exam" : "Practice"} ·{" "}
                    {a.createdAt.toLocaleDateString("en-GB", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-3">
                  <span className="font-bold">
                    {a.totalScore}/{a.totalPossible} ({a.correct}/{a.total} correct)
                  </span>
                  {a.correct < a.total && <RetryMistakesButton attemptId={a.id} />}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <ParentLinkManager initialLinks={parentLinks} />

      <div className="card mt-6">
        <h2 className="section-title">Tutorial centre</h2>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          Students: join your centre&rsquo;s cohort with its join code. Centres: follow your
          students&rsquo; practice summaries from the centre dashboard.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link href="/centre/join" className="btn btn-secondary">
            Join my centre
          </Link>
          <Link href="/centre" className="btn btn-secondary">
            Centre dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
