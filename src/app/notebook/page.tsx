import type { Metadata } from "next";
import Link from "next/link";
import NotebookList from "@/components/NotebookList";
import type { ResultWithBookmark } from "@/components/QuestionResultCard";
import { requireUser } from "@/lib/gating";
import { prisma } from "@/lib/prisma";
import { hasActiveSubscription } from "@/lib/subscription";
import { findQuestion } from "@/lib/questionLookup.server";
import { toSearchResult } from "@/lib/questionSearch";
import { BOOKMARK_LIMIT } from "@/lib/notebook";
import { formatNaira, getMonthlyPriceNgn } from "@/lib/pricing";
import type { SubjectSlug } from "@/lib/jamb";

export const metadata: Metadata = {
  title: "My Notebook | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * My Notebook: the student's saved questions, synced to the
 * account (they survive a phone change). A non-subscriber sees
 * the same truncated preview as search — a bookmark made while
 * subscribed is not a free copy of the bank.
 */
export default async function NotebookPage() {
  const { id: userId } = await requireUser("/notebook");
  const subscribed = await hasActiveSubscription(userId);
  const rows = prisma
    ? await prisma.bookmark.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: BOOKMARK_LIMIT,
      })
    : [];
  const items: ResultWithBookmark[] = [];
  for (const row of rows) {
    const entry = await findQuestion(row.subject as SubjectSlug, row.batch, row.questionId);
    if (!entry) continue;
    items.push({ ...toSearchResult(entry, subscribed), bookmarked: true });
  }
  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">My Notebook</h1>
      </div>
      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
        Questions you saved, kept on your account. Find more with{" "}
        <Link href="/search" className="font-bold text-tg-blue underline">
          question search
        </Link>
        .
      </p>
      {!subscribed && items.length > 0 && (
        <div className="card mt-6">
          <p className="text-sm leading-relaxed text-slate-600">
            You are seeing short previews. Subscribe for {formatNaira(getMonthlyPriceNgn())}
            /month to open your saved questions in full.
          </p>
          <Link href="/subscribe?next=%2Fnotebook" className="btn btn-primary mt-3">
            Subscribe — {formatNaira(getMonthlyPriceNgn())}/month
          </Link>
        </div>
      )}
      <NotebookList initial={items} />
    </div>
  );
}
