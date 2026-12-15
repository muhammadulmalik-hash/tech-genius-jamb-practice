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
import ProfilePictureManager from "@/components/ProfilePictureManager";
import NewUserTips from "@/components/NewUserTips";
import { computeStreak } from "@/lib/streak";
import { sessionsFromAttempts } from "@/lib/progressSummary";
import { loadProgressInputs } from "@/lib/progressData";
import { listParentLinks } from "@/lib/parentLink";
import { requireUser } from "@/lib/gating";
import { prisma } from "@/lib/prisma";
import { getLatestSubscription } from "@/lib/subscription";
import { practiceSubjectBySlug, subjectBySlug } from "@/lib/jamb";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "My Account | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

export default async function AccountPage() {
  const user = await requireUser("/account");
  const latest = await getLatestSubscription(user.id);
  // Never let the centre-seat lookup crash My Account (e.g. while a
  // migration is still rolling out) — the rest of the page must load.
  const centreMembership = prisma
    ? await prisma.centreMember
        .findFirst({
          where: { userId: user.id, removedAt: null },
          select: { seatEndsAt: true, centre: { select: { name: true } } },
          orderBy: { createdAt: "desc" },
        })
        .catch((err) => {
          console.error("centre membership lookup failed", err);
          return null;
        })
    : null;
  const active = latest && latest.endsAt > new Date() ? latest : null;
  const attempts = prisma
    ? await prisma.attempt.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        take: 20,
      })
    : [];

  // Synced offline-pack attempts belong in Recent sessions too.
  const offlineAttempts = prisma
    ? await prisma.offlinePackAttempt.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        take: 20,
      })
    : [];
  const offlineDownloads = prisma && offlineAttempts.length > 0
    ? await prisma.offlinePackDownload.findMany({
        where: { id: { in: [...new Set(offlineAttempts.map((a) => a.packDownloadId))] } },
        select: { id: true, kind: true, subject: true, topic: true },
      })
    : [];
  const downloadById = new Map(offlineDownloads.map((d) => [d.id, d]));
  const recentSessions = [
    ...attempts.map((a) => ({
      id: a.id,
      title: a.title,
      kindLabel: a.mode === "mock" ? "Mock exam" : "Practice",
      createdAt: a.createdAt,
      scoreLabel: `${a.totalScore}/${a.totalPossible} (${a.correct}/${a.total} correct)`,
      retryAttemptId: a.correct < a.total ? a.id : null,
      retryOffline: false,
    })),
    ...offlineAttempts.map((a) => {
      const d = downloadById.get(a.packDownloadId);
      const subjectName = d ? (practiceSubjectBySlug(d.subject)?.name ?? d.subject) : null;
      const title =
        d?.kind === "full-mock"
          ? "Full mock session"
          : d?.topic
            ? `${subjectName} — ${d.topic}`
            : subjectName
              ? `${subjectName} pack`
              : "Offline pack";
      return {
        id: `offline-${a.id}`,
        title,
        kindLabel: "Offline pack",
        createdAt: a.createdAt,
        scoreLabel: `${a.correct}/${a.total} correct`,
        retryAttemptId: a.correct < a.total ? a.id : null,
        retryOffline: true,
      };
    }),
  ]
    .sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime())
    .slice(0, 20);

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

  const pictureRow = prisma ? await prisma.user.findUnique({ where:{id:user.id}, select:{profilePictureUpdatedAt:true} }) : null;
  const initials = user.name.split(/\s+/).filter(Boolean).slice(0,2).map((part)=>part[0]?.toUpperCase()).join("") || "TG";
  return (
    <div className={styles.account}>
      <section className={styles.hero}>
        <p className={styles.eyebrow}>My account · Student dashboard</p>
        <div className={styles.profile}>
          <ProfilePictureManager initials={initials} name={user.name} initialUpdatedAt={pictureRow?.profilePictureUpdatedAt?.toISOString() ?? null} className={styles.avatar} />
          <div>
            <h1 className={styles.name}>{user.name}</h1>
            <p className={styles.email}>{user.email}</p>
            <span className={styles.status}>{active ? "Subscription active" : "Free account"}</span>
          </div>
        </div>
        <dl className={styles.meta}>
          <div className={styles.metaCard}><dt>Aspiring course</dt><dd>{user.course?.trim() ? user.course : "Not set yet"}</dd></div>
          <div className={styles.metaCard}><dt>JAMB subjects</dt><dd>{user.jambSubjects.length > 0 ? user.jambSubjects.map((s) => subjectBySlug(s)?.name ?? s).join(" · ") : "Not set yet"}</dd></div>
        </dl>
        <div className={styles.heroActions}>
          <Link href="/onboarding" className="btn btn-secondary">{user.course && user.jambSubjects.length > 0 ? "Change course & subjects" : "Select course & subjects"}</Link>
          <SignOutButton />
        </div>
      </section>

      <nav className={styles.quick} aria-label="Study tools">
        <Link href="/syllabus" className={styles.tile}><i className={styles.tileMark}>◎</i><strong>Syllabus</strong><span>Mastery map and coverage</span></Link>
        <Link href="/forecast" className={styles.tile}><i className={styles.tileMark}>↗</i><strong>Score forecaster</strong><span>Your projected score range</span></Link>
        <Link href="/cards" className={styles.tile}><i className={styles.tileMark}>▦</i><strong>Mistake cards</strong><span>Review questions you missed</span></Link>
        <Link href="/flashcards" className={styles.tile}><i className={styles.tileMark}>◇</i><strong>Flashcards</strong><span>Revise by subject and topic</span></Link>
        <Link href="/offline-packs" className={styles.tile}><i className={styles.tileMark}>↓</i><strong>Offline packs</strong><span>Download now, practise with no data</span></Link>
      </nav>

      <NewUserTips userId={user.id} firstName={user.name.split(/\s+/)[0]} variant="account" />

      <div className={styles.sectionHead}><div><p>Your momentum</p><h2>Countdown &amp; consistency</h2></div></div>
      <div className={`${styles.grid} ${styles.gridTwo}`}>
        <UtmeCountdown nowIso={new Date().toISOString()} />
        <StreakCard streak={streak} />
      </div>

      <div className={styles.sectionHead}><div><p>Today’s focus</p><h2>What to fix next</h2></div></div>
      <div className={`${styles.grid} ${styles.gridEqual}`}>
        <TodayCard user={user} />
        {!active && <LevelCheckCard signedIn />}
      </div>

      <div className={styles.sectionHead}><div><p>Access &amp; progress</p><h2>Subscription and subjects</h2></div></div>
      <div className={`${styles.grid} ${styles.gridEqual}`}>
      <div className={`card ${styles.subscription}`}>
        <h2 className="section-title">Subscription</h2>
        {active ? (<>
            <p className="alert alert-ok mt-3">Active until {active.endsAt.toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric"})}.</p>
            <p className="mt-3 text-sm text-slate-600">Full usage is on — answer every question in every mock exam and practice session.</p>
            <div className="mt-4 flex flex-wrap gap-3"><Link href="/mock" className="btn btn-primary">Take a mock exam</Link><Link href="/subscribe" className="btn btn-secondary">Extend subscription</Link></div>
          </>) : latest ? (<>
            <p className="alert alert-warn mt-3">Your subscription ended on {latest.endsAt.toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric"})}.</p>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">You still get 10 free answers on each new test. Renew for full usage — unlimited questions on every mock exam and practice session — — plans from ₦500 for a week.</p>
            <Link href="/subscribe" className="btn btn-primary mt-4">Renew subscription — choose a plan</Link>
          </>) : (<>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">Every test starts with 10 free answers. Subscribe for full usage — unlimited questions on every mock exam and practice session — — plans from ₦500 for a week.</p>
            <Link href="/subscribe" className="btn btn-primary mt-4">Subscribe for full usage — choose a plan</Link>
          </>)}
      </div>

      {perSubject.size > 0 && (
        <div className="card">
          <h2 className="section-title">Your subjects, so far</h2>
          <div className="mt-4 space-y-3">
            {[...perSubject.entries()].map(([slug, stats]) => {
              const pct = stats.total > 0 ? Math.round((stats.correct / stats.total) * 100) : 0;
              return (<div key={slug} className={styles.subjectRow}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm"><span className="font-bold text-tg-blue-deep">{practiceSubjectBySlug(slug)?.name ?? slug}</span><span className="font-semibold text-slate-600">{stats.correct}/{stats.total} correct ({pct}%) · {stats.sessions} session{stats.sessions === 1 ? "" : "s"}</span></div>
                  <div className={`mt-2 overflow-hidden rounded-full ${styles.bar}`}><div className="h-full rounded-full" style={{ width: `${pct}%` }} /></div>
                </div>);
            })}
          </div>
        </div>)}
      </div>

      <div className={styles.sectionHead}><div><p>History</p><h2>Recent sessions</h2></div></div>
      <div className="card">
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="section-title">Recent sessions</h2>{recentSessions.length > 0 && <ClearSessionsButton />}</div>
        {recentSessions.length === 0 ? <p className="mt-3 text-sm text-slate-600">No sessions yet. Take a mock exam or practise a subject and your scores will show up here.</p> : (
          <ul className="mt-4 space-y-3">{recentSessions.map((a) => (
              <li key={a.id} className={`flex flex-wrap items-baseline justify-between gap-2 border text-sm ${styles.session}`}>
                <span><strong className="text-tg-blue-deep">{a.title}</strong>{" "}<span className="text-slate-500">· {a.kindLabel} · {a.createdAt.toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"})}</span></span>
                <span className="flex flex-wrap items-center gap-3"><span className="font-bold">{a.scoreLabel}</span>{a.retryAttemptId && <RetryMistakesButton attemptId={a.retryAttemptId} offline={a.retryOffline} />}</span>
              </li>))}</ul>)}
      </div>

      <div className={styles.sectionHead}><div><p>Support circle</p><h2>Parent &amp; centre</h2></div></div>
      <div className={`${styles.grid} ${styles.gridEqual}`}>
      <ParentLinkManager initialLinks={parentLinks} />
      <div className="card">
        <h2 className="section-title">Tutorial centre</h2>
        {centreMembership ? (
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            You are in <strong>{centreMembership.centre.name}</strong>&rsquo;s cohort.
            {centreMembership.seatEndsAt && centreMembership.seatEndsAt > new Date()
              ? <> Your centre seat gives you <strong>full access until {centreMembership.seatEndsAt.toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric"})}</strong>.</>
              : <> Enter your centre&rsquo;s join code to claim a seat if one is available.</>}
          </p>
        ) : (
          <p className="mt-3 text-sm leading-relaxed text-slate-600">Students: enter your centre&rsquo;s join code to join its cohort and claim a seat for full access. Centres: follow your students&rsquo; practice summaries from the centre dashboard.</p>
        )}
        <div className="mt-4 flex flex-wrap gap-3"><Link href="/centre/join" className="btn btn-secondary">Join my centre</Link><Link href="/centre" className="btn btn-secondary">Centre dashboard</Link></div>
      </div>
      </div>
    </div>
  );
}
