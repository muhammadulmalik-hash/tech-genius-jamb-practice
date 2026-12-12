import type { Metadata } from "next";
import Link from "next/link";
import QuestionSearch from "@/components/QuestionSearch";
import { requireUser } from "@/lib/gating";
import { PRACTICE_SUBJECTS } from "@/lib/jamb";
import { getQuestionBatch, hasActiveSubscription } from "@/lib/subscription";
import { loadSubjectTopics } from "@/lib/questionLookup.server";
import { getMonthlyPriceNgn } from "@/lib/pricing";

export const metadata: Metadata = {
  title: "Search Questions | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * Question search: keyword + subject + topic over the student's
 * current question set. Auth required; what a result may show
 * is decided server-side by subscription (see
 * src/lib/questionSearch.ts) — this page only supplies the
 * topic lists for the filter.
 */
export default async function SearchPage() {
  const { id: userId } = await requireUser("/search");
  const subscribed = await hasActiveSubscription(userId);
  const batch = await getQuestionBatch(userId);
  const topicsBySubject: Record<string, string[]> = {};
  for (const s of PRACTICE_SUBJECTS) {
    topicsBySubject[s.slug] = await loadSubjectTopics(s.slug, batch);
  }
  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Search questions</h1>
      </div>
      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
        Find questions by keyword, subject or topic — then save the ones you want to revisit
        to{" "}
        <Link href="/notebook" className="font-bold text-tg-blue underline">
          My Notebook
        </Link>
        .
      </p>
      <QuestionSearch
        topicsBySubject={topicsBySubject}
        subscribed={subscribed}
        priceNgn={getMonthlyPriceNgn()}
      />
    </div>
  );
}
