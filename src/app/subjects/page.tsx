import type { Metadata } from "next";
import Link from "next/link";
import { SUBJECTS } from "@/lib/jamb";
import { SUBJECT_INDEX_SEO, pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata(SUBJECT_INDEX_SEO);

/**
 * The /subjects index: every JAMB subject on one page, each
 * linking to its own landing page. No prices and no subscription
 * mentions anywhere — nothing about subscription appears on the
 * public site.
 */
export default function SubjectsIndexPage() {
  return (
    <div>
      {/* Hero */}
      <section className="hero-gradient rounded-3xl px-6 py-10 text-white shadow-[var(--shadow-hero)] sm:px-10 sm:py-12">
        <p className="eyebrow !text-sky-200">JAMB past questions</p>
        <h1 className="mt-2 max-w-2xl text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">
          JAMB Past Questions by Subject
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-sky-100">
          Real JAMB past questions for every subject, to practise online —
          timed like the real exam and scored out of 100, with answers and
          explanations. Pick a subject to see what its bank covers, then
          start practising.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/mock" className="btn bg-white !text-tg-blue-deep hover:bg-tg-mist">
            Take a full mock exam
          </Link>
          <Link
            href="/practice"
            className="btn border border-white/60 text-white hover:bg-white/10"
          >
            Practise by subject
          </Link>
        </div>
      </section>

      {/* All subjects */}
      <section className="mt-8">
        <p className="eyebrow">All 26 subjects</p>
        <h2 className="section-title mt-1">Pick a subject</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {SUBJECTS.map((subject) => (
            <Link
              key={subject.slug}
              href={`/subjects/${subject.slug}`}
              className="card !p-5 transition-shadow hover:shadow-[var(--shadow-lift)]"
            >
              <p className="font-bold text-tg-blue-deep">{subject.name}</p>
              <p className="mt-1 text-sm text-slate-600">
                {subject.mockCount} questions in a mock, scored out of 100.
              </p>
              <p className="mt-2 text-sm font-bold text-tg-blue">Practise →</p>
            </Link>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section className="card mt-8">
        <p className="eyebrow">How it works</p>
        <h2 className="section-title mt-1">Sit it like the real JAMB</h2>
        <ol className="mt-4 space-y-3 text-sm leading-relaxed text-slate-700">
          <li>
            <strong className="text-tg-blue-deep">1. A full mock is 180 questions in 2 hours.</strong>{" "}
            Use of English plus any 3 subjects, scored out of 400 like the
            real JAMB, with your score shown at once and a breakdown per
            subject.
          </li>
          <li>
            <strong className="text-tg-blue-deep">2. Or practise one subject at a time.</strong>{" "}
            Untimed by default, with a timed option, and your progress is
            saved to your account.
          </li>
          <li>
            <strong className="text-tg-blue-deep">3. Your subjects come from your course.</strong>{" "}
            Pick your aspiring course and your JAMB subjects are
            auto-selected from the course&apos;s JAMB combination.
          </li>
        </ol>
      </section>
    </div>
  );
}
