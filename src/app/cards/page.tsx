import type { Metadata } from "next";
import Link from "next/link";
import MistakeCardSession from "@/components/MistakeCardSession";
import { loadSavedAttempts } from "@/lib/attemptHistory.server";
import { requireUser } from "@/lib/gating";
import { SUBJECTS } from "@/lib/jamb";
import {
  buildDailySession,
  mistakeCardsFromAttempts,
  type CardReviewState,
} from "@/lib/mistakeCards";
import { prisma } from "@/lib/prisma";
import { hasActiveSubscription } from "@/lib/subscription";

export const metadata: Metadata = {
  title: "Mistake Cards | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * Mistake Cards (strategy §2.6): flashcards made from the
 * questions this student actually answered and got wrong,
 * resurfaced on a spaced-repetition ladder in a short daily
 * session. Derivation and the free-cap leak rule live in
 * src/lib/mistakeCards.ts; only the schedule is stored
 * (MistakeCardState), never the card content.
 */
export default async function CardsPage() {
  const user = await requireUser("/cards");
  const [attempts, subscribed] = await Promise.all([
    loadSavedAttempts(user.id),
    hasActiveSubscription(user.id),
  ]);
  const cards = mistakeCardsFromAttempts(attempts, { subscribed });

  const stateRows = prisma
    ? await prisma.mistakeCardState.findMany({ where: { userId: user.id } })
    : [];
  const states: CardReviewState[] = stateRows.map((r) => ({
    questionId: r.questionId,
    repetitions: r.repetitions,
    intervalDays: r.intervalDays,
    lapses: r.lapses,
    dueAt: r.dueAt.getTime(),
    lastReviewedAt: r.lastReviewedAt?.getTime() ?? null,
  }));

  // eslint-disable-next-line react-hooks/purity -- server component: "today" is read once per request to decide which cards are due; this never re-renders on the client.
  const daily = buildDailySession(cards, states, Date.now());
  const subjectNames = Object.fromEntries(SUBJECTS.map((s) => [s.slug, s.name]));

  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Mistake cards</h1>
      </div>
      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
        Flashcards made from your own wrong answers — the exact questions that
        already cost you marks. A short session each day: cards you know return
        after longer and longer gaps, cards you don&apos;t know come back tomorrow.
        Answer a question correctly in a test and its card retires by itself.
      </p>

      <div className="mt-6">
        {daily.totalCards === 0 ? (
          <section className="card">
            <h2 className="section-title">No mistake cards yet</h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Cards are made automatically from questions you answer and get wrong
              in a mock or practice session. Sit a session, and every question you
              miss becomes a card here until you have it down.
            </p>
            <Link href="/practice" className="btn btn-primary mt-4">
              Practise by subject
            </Link>
          </section>
        ) : daily.session.length === 0 ? (
          <section className="card">
            <h2 className="section-title">All caught up</h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              You have {daily.totalCards}{" "}
              {daily.totalCards === 1 ? "card" : "cards"}, and none are due today —
              spacing them out is what makes them stick. Come back tomorrow, or
              earn new cards in a practice session.
            </p>
            <Link href="/practice" className="btn btn-secondary mt-4">
              Practise by subject
            </Link>
          </section>
        ) : (
          <>
            <p className="mb-4 text-sm text-slate-600">
              Today: {daily.session.length}{" "}
              {daily.session.length === 1 ? "card" : "cards"}
              {daily.dueCount > 0 ? ` (${daily.dueCount} due for review` : " ("}
              {daily.newCount > 0
                ? `${daily.dueCount > 0 ? ", " : ""}${daily.newCount} new`
                : ""}
              ). {daily.totalCards} in your deck
              {daily.waitingBeyondToday > 0
                ? ` — ${daily.waitingBeyondToday} more wait beyond today, so the session stays short`
                : ""}
              .
            </p>
            <MistakeCardSession cards={daily.session} subjectNames={subjectNames} />
          </>
        )}
      </div>
    </div>
  );
}
