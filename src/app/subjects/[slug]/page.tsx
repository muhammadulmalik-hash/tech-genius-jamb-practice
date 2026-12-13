import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SUBJECTS, subjectBySlug } from "@/lib/jamb";
import { QUESTION_BATCH_COUNT, loadQuestionBank } from "@/lib/questions";
import { pageMetadata, subjectSeo } from "@/lib/seo";
import { subjectPageIntro } from "@/lib/subjectPages";

/**
 * One static landing page per JAMB subject. The pages describe
 * the bank — they never show bank questions, so the free-trial
 * protections are not bypassed — and they carry no prices and
 * no subscription mentions: nothing about subscription appears
 * on the public site. Wounds to Wings is practice-only and is
 * not in SUBJECTS, so it gets no page here.
 */
export const dynamicParams = false;

export function generateStaticParams(): { slug: string }[] {
  return SUBJECTS.map((subject) => ({ slug: subject.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const subject = subjectBySlug(slug);
  if (!subject) notFound();
  return pageMetadata(subjectSeo(subject));
}

export default async function SubjectPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const subject = subjectBySlug(slug);
  if (!subject) notFound();

  // Both sets, so the intro covers the whole bank, not just
  // the set a student happens to be on.
  const banks = await Promise.all(
    Array.from({ length: QUESTION_BATCH_COUNT }, (_, i) =>
      loadQuestionBank(subject.slug, i + 1),
    ),
  );
  const setCounts = banks.map((bank) => bank.length);
  const otherSubjects = SUBJECTS.filter((s) => s.slug !== subject.slug);

  return (
    <div>
      {/* Hero */}
      <section className="hero-gradient rounded-3xl px-6 py-10 text-white shadow-[var(--shadow-hero)] sm:px-10 sm:py-12">
        <p className="eyebrow !text-sky-200">JAMB past questions</p>
        <h1 className="mt-2 max-w-2xl text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">
          JAMB {subject.name} Past Questions
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-sky-100">
          {subjectPageIntro(subject, setCounts)}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href={`/practice?subject=${subject.slug}`}
            className="btn bg-white !text-tg-blue-deep hover:bg-tg-mist"
          >
            Start practising {subject.name}
          </Link>
          <Link
            href="/mock"
            className="btn border border-white/60 text-white hover:bg-white/10"
          >
            Take a full mock exam
          </Link>
        </div>
      </section>

      {/* How the exam works */}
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
            <strong className="text-tg-blue-deep">2. Or practise {subject.name} on its own.</strong>{" "}
            Untimed by default, with a timed option, and your progress is
            saved to your account.
          </li>
          <li>
            <strong className="text-tg-blue-deep">3. Your subjects come from your course.</strong>{" "}
            Pick your aspiring course and your JAMB subjects are
            auto-selected from the course&apos;s JAMB combination.
          </li>
        </ol>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href={`/practice?subject=${subject.slug}`} className="btn btn-primary">
            Practise {subject.name}
          </Link>
          <Link href="/mock" className="btn btn-secondary">
            Take a full mock exam
          </Link>
        </div>
      </section>

      {/* More subjects */}
      <section className="mt-8">
        <p className="eyebrow">More subjects</p>
        <h2 className="section-title mt-1">Past questions for every other JAMB subject</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {otherSubjects.map((other) => (
            <Link
              key={other.slug}
              href={`/subjects/${other.slug}`}
              className="card !p-5 transition-shadow hover:shadow-[var(--shadow-lift)]"
            >
              <p className="font-bold text-tg-blue-deep">{other.name}</p>
              <p className="mt-1 text-sm text-slate-600">
                {other.mockCount} questions in a mock, scored out of 100.
              </p>
              <p className="mt-2 text-sm font-bold text-tg-blue">Practise →</p>
            </Link>
          ))}
        </div>
        <p className="mt-6 text-sm">
          <Link href="/subjects" className="font-bold text-tg-blue hover:underline">
            See all 26 subjects →
          </Link>
        </p>
      </section>
    </div>
  );
}
