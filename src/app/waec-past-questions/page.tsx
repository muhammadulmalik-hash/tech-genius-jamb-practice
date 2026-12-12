import type { Metadata } from "next";
import Link from "next/link";
import { WAEC_SEO, pageMetadata } from "@/lib/seo";

export const metadata: Metadata = {
  ...pageMetadata(WAEC_SEO),
  robots: { index: true, follow: true },
};

const SUBJECTS = [
  "English Language", "Mathematics", "Biology", "Chemistry", "Physics",
  "Further Mathematics", "Economics", "Government", "Literature in English",
  "Civic Education", "Agricultural Science", "Computer Studies",
  "Data Processing", "Commerce", "Principles of Accounts", "Geography",
  "Christian Religious Studies", "Islamic Religious Studies", "Marketing",
  "Animal Husbandry", "Yoruba", "Visual Arts", "Physical Education",
  "Catering Craft Practice",
];

/**
 * Public WAEC/GCE landing page: the indexable front door to the
 * sign-in-only /waec test flow. Features only — no prices and no
 * subscription mentions, same rule as the /subjects pages, and no
 * bank questions are shown here.
 */
export default function WaecPastQuestionsPage() {
  return (
    <div>
      <section className="hero-gradient rounded-3xl px-6 py-10 text-white shadow-[var(--shadow-hero)] sm:px-10 sm:py-12">
        <p className="eyebrow !text-sky-200">WAEC / GCE past questions</p>
        <h1 className="mt-2 max-w-2xl text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">
          WAEC / GCE Past Questions, Practised Online
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-sky-100">
          Over 200 real WAEC / GCE past papers across 24 subjects, from 2016
          to 2025 — including English Language and Mathematics. Pick a
          subject and a year, take the paper as a practice test, timed or
          untimed, and review your answers and worked solutions after
          submission.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/signin?next=/waec" className="btn bg-white !text-tg-blue-deep hover:bg-tg-mist">
            Sign in to practise WAEC / GCE
          </Link>
          <Link href="/subjects" className="btn border border-white/60 text-white hover:bg-white/10">
            JAMB past questions by subject
          </Link>
        </div>
      </section>

      <section className="mt-8">
        <p className="eyebrow">All 24 subjects</p>
        <h2 className="section-title mt-1">Subjects you can practise</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {SUBJECTS.map((name) => (
            <div key={name} className="card !p-5">
              <p className="font-bold text-tg-blue-deep">{name}</p>
              <p className="mt-1 text-sm text-slate-600">Past papers, 2016–2025.</p>
            </div>
          ))}
        </div>
      </section>

      <section className="card mt-8">
        <p className="eyebrow">How it works</p>
        <h2 className="section-title mt-1">Subject, year, then your pace</h2>
        <ol className="mt-4 space-y-3 text-sm leading-relaxed text-slate-700">
          <li><strong className="text-tg-blue-deep">1. Pick a subject.</strong> English Language first, then Mathematics and every other subject above.</li>
          <li><strong className="text-tg-blue-deep">2. Pick a year.</strong> Available years from 2016 to 2025, newest first.</li>
          <li><strong className="text-tg-blue-deep">3. Choose Timed or Untimed.</strong> Timed papers run on the clock and submit when time runs out; untimed lets you work at your own pace.</li>
          <li><strong className="text-tg-blue-deep">4. Submit and review.</strong> See your result with the correct answers and worked solutions, in the order you answered.</li>
        </ol>
        <div className="mt-6">
          <Link href="/signin?next=/waec" className="btn bg-tg-blue-deep text-white hover:opacity-90">
            Start practising
          </Link>
        </div>
      </section>
    </div>
  );
}
