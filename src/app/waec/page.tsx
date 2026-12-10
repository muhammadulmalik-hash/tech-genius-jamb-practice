import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/gating";
import { hasActiveSubscription } from "@/lib/subscription";
import { listWaecPapers } from "@/lib/waec";

export const metadata: Metadata = {
  title: "WAEC / GCE Past Questions | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * WAEC / GCE: pick a subject and a year, then take that paper
 * as a practice test.
 *
 * Paid-only at entry: a student without an active subscription
 * is sent to subscribe — there is no free trial here, and the
 * page itself says nothing about prices or subscriptions. One
 * paper per subject per year (WAEC and GCE in one, exactly as
 * the sources serve them), so there is no diet choice. Only
 * papers that have actually landed in the bank are offered: a
 * subject or year with no file simply does not appear.
 */
export default async function WaecPage() {
  const user = await requireUser("/waec");
  if (!(await hasActiveSubscription(user.id))) {
    redirect(`/subscribe?next=${encodeURIComponent("/waec")}`);
  }
  const papers = await listWaecPapers();
  const bySubject = new Map<string, { name: string; papers: { year: number; totalQuestions: number }[] }>();
  for (const paper of papers) {
    const entry = bySubject.get(paper.subjectSlug) ?? { name: paper.subject, papers: [] };
    entry.papers.push({ year: paper.year, totalQuestions: paper.totalQuestions });
    bySubject.set(paper.subjectSlug, entry);
  }

  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">WAEC / GCE past questions</h1>
      </div>
      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
        Pick a subject and a year, then take that paper as a practice test — with answers and
        worked solutions when you submit.
      </p>
      {papers.length === 0 ? (
        <p className="card mt-6 text-sm text-slate-600">
          No WAEC papers are available yet. New papers appear here as they are added.
        </p>
      ) : (
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {[...bySubject.entries()].map(([slug, entry]) => (
            <div key={slug} className="card">
              <p className="font-bold text-tg-blue-deep">{entry.name}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {entry.papers.map((paper) => (
                  <Link
                    key={paper.year}
                    href={`/waec/${slug}/${paper.year}`}
                    className="btn btn-primary btn-sm"
                  >
                    {paper.year} · {paper.totalQuestions} questions
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
