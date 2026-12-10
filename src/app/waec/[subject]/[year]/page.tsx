import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import WaecExamRoom from "@/components/WaecExamRoom";
import { requireUser } from "@/lib/gating";
import { hasActiveSubscription } from "@/lib/subscription";
import { loadWaecPaper, toWaecClientQuestions } from "@/lib/waec";

export const metadata: Metadata = {
  title: "WAEC / GCE Past Questions | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * One WAEC paper as a practice test: the whole paper, in paper
 * order, untimed, with worked solutions in the review after
 * submitting.
 *
 * Paid-only at entry, like the picker: a student without an
 * active subscription is sent to subscribe before the paper
 * loads. The room receives only the client-safe paper — stems,
 * options and diagrams, never the correct letters or the
 * solutions — and scoring happens server-side after submit.
 */
export default async function WaecTestPage({
  params,
}: {
  params: Promise<{ subject: string; year: string }>;
}) {
  const { subject, year: rawYear } = await params;
  const year = Number(rawYear);
  const next = `/waec/${subject}/${rawYear}`;
  const user = await requireUser(next);
  if (!(await hasActiveSubscription(user.id))) {
    redirect(`/subscribe?next=${encodeURIComponent(next)}`);
  }
  if (!Number.isInteger(year)) notFound();
  const paper = await loadWaecPaper(subject, year);
  if (!paper) notFound();
  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">{paper.paper}</h1>
      </div>
      <div className="mt-4">
        <WaecExamRoom
          title={paper.paper}
          subject={paper.subjectSlug}
          year={paper.year}
          questions={toWaecClientQuestions(paper)}
        />
      </div>
    </div>
  );
}
