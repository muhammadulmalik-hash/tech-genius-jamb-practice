import type { Metadata } from "next";
import { resolveParentView } from "@/lib/parentLink";
import { practiceSubjectBySlug } from "@/lib/jamb";
import ParentGiftForm from "@/components/ParentGiftForm";
import { formatNaira, getMonthlyPriceNgn } from "@/lib/pricing";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "Student Progress | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * Parent progress view (Phase 2, §2.20): read-only, no account,
 * aggregates only. An unknown, revoked or expired link all show
 * the same message. The gift button opens guest checkout scoped
 * to this token; no parent account is needed.
 */
export default async function ParentPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const view = await resolveParentView(token);

  if (!view) {
    return (
      <div className={styles.page}>
        <div className={`${styles.card} ${styles.unavailable}`}>
          <p className={styles.scoreLabel}>Student progress</p>
          <h1>This progress link is not available</h1>
          <p>
            The link may have expired, or the student may have revoked it. Ask your child to
            create a fresh parent progress link from their account page.
          </p>
        </div>
      </div>
    );
  }

  const { summary, countdown } = view;
  const projected = summary.projected;
  const initials =
    view.studentFirstName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "TG";

  return (
    <div className={styles.page}>
      <section className={styles.hero}>
        <p className={styles.eyebrow}>Student progress · Parent view</p>
        <div className={styles.profile}>
          <span className={styles.avatar} aria-hidden="true">
            {initials}
          </span>
          <div>
            <h1 className={styles.name}>{view.studentFirstName}&rsquo;s progress</h1>
            <span className={styles.countdown}>{countdown.headline}</span>
          </div>
        </div>
        <dl className={styles.meta}>
          <div className={styles.metaCard}>
            <dt>Practice sessions, last 7 days</dt>
            <dd>{summary.sessionsLast7Days}</dd>
          </div>
          <div className={styles.metaCard}>
            <dt>Practice sessions, last 28 days</dt>
            <dd>{summary.sessionsLast28Days}</dd>
          </div>
          <div className={styles.metaCard}>
            <dt>Current streak</dt>
            <dd>
              {summary.streak.current} {summary.streak.current === 1 ? "day" : "days"}
              {summary.streak.freezeBank > 0 ? (
                <small>
                  {summary.streak.freezeBank} freeze{summary.streak.freezeBank === 1 ? "" : "s"}{" "}
                  banked
                </small>
              ) : null}
            </dd>
          </div>
          <div className={styles.metaCard}>
            <dt>Projected UTME score</dt>
            <dd>{projected ? `${projected.latest}/400` : "No full mock yet"}</dd>
          </div>
        </dl>
      </section>

      <div className={styles.sectionHead}>
        <p>Mock performance</p>
        <h2>Projected UTME score</h2>
      </div>
      <div className={`${styles.card} ${styles.scoreCard}`}>
        <p className={styles.scoreLabel}>Projected UTME score (from mock exams)</p>
        {projected ? (
          <>
            <p className={styles.scoreValue}>
              {projected.latest}
              <small>/400</small>
            </p>
            {projected.delta !== null ? (
              <p className={styles.scoreNote}>
                {projected.delta >= 0 ? "+" : ""}
                {projected.delta} since the previous mock
              </p>
            ) : null}
            <div className={styles.scoreBar} aria-hidden="true">
              <div style={{ width: `${Math.min(100, Math.max(0, (projected.latest / 400) * 100))}%` }} />
            </div>
          </>
        ) : (
          <p className={styles.scoreNote}>No full mock yet</p>
        )}
      </div>

      <div className={styles.sectionHead}>
        <p>Focus areas</p>
        <h2>Topics to work on</h2>
      </div>
      <div className={styles.card}>
        {summary.weakTopics.length === 0 ? (
          <p className={styles.empty}>
            Not enough answered questions yet to name weak topics honestly.
          </p>
        ) : (
          <ul className="space-y-3">
            {summary.weakTopics.map((t) => (
              <li key={`${t.subject}-${t.topic}`} className={styles.topicRow}>
                <div className={styles.topicTop}>
                  <span>
                    <span className={styles.topicName}>{t.topic}</span>
                    {t.subject ? (
                      <span className={styles.topicSubject}>
                        {" "}
                        · {practiceSubjectBySlug(t.subject)?.name ?? t.subject}
                      </span>
                    ) : null}
                  </span>
                  <span className={styles.topicStat}>
                    {t.correct}/{t.attempted} correct ({t.accuracyPct}%)
                  </span>
                </div>
                <div className={styles.bar} aria-hidden="true">
                  <div style={{ width: `${Math.min(100, Math.max(0, t.accuracyPct))}%` }} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <section className={styles.giftCard}>
        <h2>Support {view.studentFirstName}&rsquo;s preparation</h2>
        <p>
          Gift or extend a subscription for {formatNaira(getMonthlyPriceNgn())} per month — no
          account needed, checkout opens straight away.
        </p>
        <ParentGiftForm
          token={token}
          studentFirstName={view.studentFirstName}
          priceDisplay={formatNaira(getMonthlyPriceNgn())}
          label="Gift or extend a subscription"
        />
      </section>
    </div>
  );
}
