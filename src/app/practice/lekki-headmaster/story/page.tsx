import type { Metadata } from "next";
import Link from "next/link";
import { LEKKI_STORY, LEKKI_STORY_NOTICE } from "@/lib/lekkiStory";
import { LEKKI_STORY_PATH, practiceSubjectBySlug } from "@/lib/jamb";
import { requireUser } from "@/lib/gating";

/**
 * Read the story — the Lekki Headmaster retelling.
 *
 * Signed-in students only, exactly like /practice: the page calls
 * requireUser with its own path, so a signed-out student is sent
 * to sign in and comes back here afterwards. Reading is free —
 * there is no paywall on the story. The free-10-answers paywall
 * applies only to answering questions (see components/ExamRoom),
 * and it is unchanged by this page.
 *
 * The page is deliberately not in the sitemap (see lib/seo
 * PUBLIC_PAGES): it is behind sign-in, so search engines should
 * not index it.
 */
export const metadata: Metadata = {
  title: "Read the Story — Lekki Headmaster | Tech Genius JAMB Practice",
  description:
    "Read the full story of The Lekki Headmaster by Kabir Alabi Garba — all 12 chapters retold — then answer the 100 practice questions.",
  robots: { index: false, follow: false },
};

const QUESTIONS_HREF = "/practice?subject=lekki-headmaster";

export default async function LekkiStoryPage() {
  await requireUser(LEKKI_STORY_PATH);
  const subject = practiceSubjectBySlug("lekki-headmaster");

  return (
    <div>
      <div className="page-heading-panel">
        <p className="eyebrow">Lekki Headmaster &middot; Read the story</p>
        <h1 className="page-title mt-1">
          The Lekki Headmaster &mdash; the story
        </h1>
      </div>

      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
        Read the whole story first, then answer the 100 questions. The
        questions test names, numbers and what happened in each chapter &mdash;
        everything below is what you need.
      </p>

      <p className="mt-4 text-sm">
        <Link href={QUESTIONS_HREF} className="font-bold text-tg-blue underline">
          Skip to the questions &rarr;
        </Link>
      </p>

      <p className="alert alert-info mt-4">{LEKKI_STORY_NOTICE}</p>

      <div className="card mt-6">
        <h2 className="section-title">About the novel</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          <strong>{LEKKI_STORY.title}</strong> by {LEKKI_STORY.author} is the
          official reading text for the JAMB Use of English paper.
        </p>
        {LEKKI_STORY.intro.map((paragraph) => (
          <p key={paragraph.slice(0, 24)} className="mt-2 text-sm leading-relaxed text-slate-700">
            {paragraph}
          </p>
        ))}
      </div>

      <div className="card mt-6">
        <h2 className="section-title">Chapters</h2>
        <ol className="mt-3 space-y-1.5 text-sm">
          {LEKKI_STORY.chapters.map((chapter) => (
            <li key={chapter.number}>
              <a
                href={`#chapter-${chapter.number}`}
                className="font-semibold text-tg-blue underline"
              >
                Chapter {chapter.number} &mdash; {chapter.title}
              </a>
            </li>
          ))}
          <li>
            <a href="#characters" className="font-semibold text-tg-blue underline">
              Main characters
            </a>
          </li>
          <li>
            <a href="#themes" className="font-semibold text-tg-blue underline">
              Themes
            </a>
          </li>
        </ol>
      </div>

      {LEKKI_STORY.chapters.map((chapter) => (
        <section
          key={chapter.number}
          id={`chapter-${chapter.number}`}
          className="card mt-6 scroll-mt-6"
        >
          <h2 className="section-title">
            Chapter {chapter.number} &mdash; {chapter.title}
          </h2>
          {chapter.paragraphs.map((paragraph) => (
            <p key={paragraph.slice(0, 24)} className="mt-3 text-sm leading-relaxed text-slate-700">
              {paragraph}
            </p>
          ))}
        </section>
      ))}

      <section id="characters" className="card mt-6 scroll-mt-6">
        <h2 className="section-title">Main characters</h2>
        <dl className="mt-3 space-y-3">
          {LEKKI_STORY.characters.map((person) => (
            <div key={person.name}>
              <dt className="text-sm font-bold text-tg-blue-deep">
                {person.name} &mdash; {person.role}
              </dt>
              <dd className="mt-0.5 text-sm leading-relaxed text-slate-700">
                {person.detail}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section id="themes" className="card mt-6 scroll-mt-6">
        <h2 className="section-title">Themes</h2>
        <dl className="mt-3 space-y-3">
          {LEKKI_STORY.themes.map((theme) => (
            <div key={theme.title}>
              <dt className="text-sm font-bold text-tg-blue-deep">{theme.title}</dt>
              <dd className="mt-0.5 text-sm leading-relaxed text-slate-700">
                {theme.text}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="card mt-6 text-center">
        <h2 className="section-title">Finished reading?</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Test yourself on the story: 100 questions, one for every part of
          the novel{subject ? ` — ${subject.name}` : ""}.
        </p>
        <div className="mt-4">
          <Link href={QUESTIONS_HREF} className="btn btn-primary">
            Start questions
          </Link>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          <Link href="/practice" className="font-bold text-tg-blue underline">
            Back to subjects
          </Link>
        </p>
      </div>
    </div>
  );
}
