import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/gating";
import { listWaecPapers } from "@/lib/waec";

export const metadata: Metadata = {
  title: "WAEC / GCE Past Questions | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * WAEC year picker for one subject, on its own page — the
 * student picks a subject on /waec, lands here to pick a
 * year (newest first), and the paper page then offers Timed
 * or Untimed before the test starts. Only years that have
 * actually landed in the bank are offered.
 */
export default async function WaecSubjectPage({
  params,
}: {
  params: Promise<{ subject: string }>;
}) {
  const { subject } = await params;
  await requireUser(`/waec/${subject}`);
  const papers = (await listWaecPapers())
    .filter((paper) => paper.subjectSlug === subject)
    .sort((a, b) => b.year - a.year);
  if (papers.length === 0) notFound();

  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">{papers[0].subject}</h1>
      </div>
      <p className="mt-6 text-sm font-bold text-tg-blue-deep">
        2. Pick a year — {papers[0].subject}
      </p>
      <div className="card mt-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {papers.map((paper) => (
            <Link
              key={paper.year}
              href={`/waec/${subject}/${paper.year}`}
              className="btn btn-primary btn-sm w-full justify-center px-2 text-center"
            >
              {paper.year} · {paper.totalQuestions} questions
            </Link>
          ))}
        </div>
        <p className="mt-3 text-sm text-slate-600">
          Next you choose Timed or Untimed, then the test starts.
        </p>
      </div>
      <p className="mt-6 text-sm">
        <Link href="/waec" className="font-bold text-tg-blue-deep">
          ← All subjects
        </Link>
      </p>
    </div>
  );
}
