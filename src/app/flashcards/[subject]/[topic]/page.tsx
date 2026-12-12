import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import FlashcardDeck from "@/components/FlashcardDeck";
import { practiceSubjectBySlug, type SubjectSlug } from "@/lib/jamb";
import { requireUser } from "@/lib/gating";
import { loadQuestionBank } from "@/lib/questions";
import { getQuestionBatch, hasActiveSubscription } from "@/lib/subscription";
import {
  FREE_FLASHCARDS,
  deckForTopic,
  flashcardSubjectPath,
  freeFlipsLeft,
  revealCard,
  servedDeck,
  shuffled,
  toFront,
  type FlashcardBack,
} from "@/lib/flashcards";
import { claimFlashcardFlip, flippedFlashcardIds } from "@/lib/flashcardFlips";

export const metadata: Metadata = {
  title: "Flashcard deck | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * Flashcards, step three: one topic's deck. Fronts are
 * shuffled for study and carry no answer key; the back of a
 * card is revealed by the server action below, which
 * enforces the free limit — first 10 flips per subject across
 * all topics for a non-subscriber, everything for a
 * subscriber — before answering, so switching topics cannot
 * reset the count and a locked card cannot flip by hand.
 */
export default async function FlashcardTopicPage({
  params,
}: {
  params: Promise<{ subject: string; topic: string }>;
}) {
  const { subject: slugParam, topic: topicParam } = await params;
  const subject = practiceSubjectBySlug(slugParam);
  if (!subject) notFound();
  const slug = subject.slug as SubjectSlug;
  const topic = decodeURIComponent(topicParam);
  const deckPath = `/flashcards/${slug}/${encodeURIComponent(topic)}`;
  const { id: userId } = await requireUser(deckPath);
  const subscribed = await hasActiveSubscription(userId);
  const batch = await getQuestionBatch(userId);
  const bank = await loadQuestionBank(slug, batch);
  const deck = deckForTopic(bank, topic);
  if (deck.length === 0) notFound();
  const flipped = subscribed
    ? new Set<string>()
    : await flippedFlashcardIds(userId, slug, batch);
  const served = servedDeck(deck, subscribed, flipped, flipped.size);
  const fronts = shuffled(served.map(toFront));

  async function reveal(id: string): Promise<FlashcardBack> {
    "use server";
    const u = await requireUser(deckPath);
    const sub = await hasActiveSubscription(u.id);
    const b = await getQuestionBatch(u.id);
    const freshDeck = deckForTopic(await loadQuestionBank(slug, b), topic);
    if (!freshDeck.some((q) => q.id === id)) throw new Error("Card not available.");
    const allowed = await claimFlashcardFlip(u.id, slug, b, id, sub);
    if (!allowed) throw new Error("Card not available.");
    const back = revealCard(freshDeck, true, id);
    if (!back) throw new Error("Card not available.");
    return back;
  }

  return (
    <div>
      <div className="page-heading-panel">
        <p className="eyebrow">{subject.name} · Flashcards</p>
        <h1 className="page-title mt-1">{topic}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {deck.length} card{deck.length === 1 ? "" : "s"} in this deck
          {subscribed
            ? ""
            : ` · first ${FREE_FLASHCARDS} flips in ${subject.name} free (${freeFlipsLeft(flipped.size)} left)`}
        </p>
      </div>

      <FlashcardDeck
        fronts={fronts}
        deckKey={`${slug}:${topic}:batch=${batch}`}
        reveal={reveal}
      />

      {!subscribed && deck.length > served.length && (
        <div className="card mt-6">
          <p className="text-sm">
            Your first {FREE_FLASHCARDS} flips in {subject.name} are free across all
            its topics. Subscribe to flip every card in every subject.
          </p>
          <Link href="/account" className="btn btn-primary btn-sm mt-3">
            Subscribe
          </Link>
        </div>
      )}

      <p className="mt-4 text-center text-xs text-slate-500">
        <Link href={flashcardSubjectPath(slug)} className="font-bold text-tg-blue underline">
          Choose another topic
        </Link>
        {" · "}
        <Link href="/flashcards" className="font-bold text-tg-blue underline">
          Choose another subject
        </Link>
      </p>
    </div>
  );
}
