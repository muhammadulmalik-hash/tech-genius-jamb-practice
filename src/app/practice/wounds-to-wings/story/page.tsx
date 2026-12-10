import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/gating";
import { WOUNDS_STORY, woundsStoryWordCount } from "@/lib/woundsStory";

/**
 * The full story of Wounds to Wings, the JAMB Use of English
 * prescribed reading text for the 2027 UTME.
 *
 * A complete chapter-by-chapter retelling of all 11 chapters —
 * every major event, character arc and turning point, in detail
 * — so a student who reads it knows the whole novel before
 * answering its questions. It is an ORIGINAL retelling written
 * in our own words, not the book: the novel is copyrighted
 * (JAMB holds the copyright; published by Centurion
 * Communication, 2026), so no passage of the book is reproduced
 * here, and students should read their own copy of the novel —
 * the novel itself is the final authority.
 *
 * Free to read, but sign-in is required (see lib/gating): the
 * story is a study aid for students with an account, not a
 * public page. It is deliberately not in the sitemap (see
 * lib/seo PUBLIC_PAGES) and carries robots noindex — it is a
 * study page, not a page anyone should find by searching.
 */
export const metadata: Metadata = {
  title: "Wounds to Wings — The Full Story | Tech Genius JAMB Practice",
  description:
    "The complete story of Wounds to Wings by Samuel Adekoya, the JAMB Use of English prescribed reading text for the 2027 UTME — all 11 chapters retold in full, free to read.",
  robots: { index: false, follow: false },
};

export default async function WoundsToWingsStoryPage() {
  await requireUser("/practice/wounds-to-wings/story");
  const wordCount = woundsStoryWordCount();
  return (
    <div>
      <div className="page-heading-panel">
        <p className="eyebrow">Tech Genius JAMB Practice</p>
        <h1 className="page-title mt-1">{WOUNDS_STORY.title}</h1>
        <p className="mt-1 text-sm text-slate-600">by {WOUNDS_STORY.author}</p>
      </div>

      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
        The prescribed reading text for the JAMB Use of English paper in the
        2027 UTME. The full story below — all 11 chapters, retold in our own
        words — is about {wordCount.toLocaleString()} words. Read it, then
        test yourself on it.
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        <Link
          href="/practice?subject=wounds-to-wings"
          className="btn btn-primary btn-sm"
        >
          Practise the questions &rarr;
        </Link>
        <Link href="/practice" className="btn btn-sm">
          Back to practice
        </Link>
      </div>

      <div className="card mt-6">
        <p className="text-sm leading-relaxed text-slate-700">
          This is an original retelling of the novel, written for study — it
          does not reproduce the book&apos;s text. The novel itself is the
          final authority: read your own copy of{" "}
          <em>Wounds to Wings: A Journey of Reclamation and Rise</em> for the
          full story, and check any detail here against it.
        </p>
      </div>

      {WOUNDS_STORY.intro.map((paragraph, i) => (
        <p
          key={i}
          className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-700"
        >
          {paragraph}
        </p>
      ))}

      {WOUNDS_STORY.chapters.map((chapter) => (
        <div key={chapter.number} className="card mt-6">
          <h2 className="section-title">
            Chapter {chapter.number}: {chapter.title}
          </h2>
          {chapter.paragraphs.map((paragraph, i) => (
            <p key={i} className="mt-2 text-sm leading-relaxed text-slate-700">
              {paragraph}
            </p>
          ))}
        </div>
      ))}

      <div className="card mt-6">
        <h2 className="section-title">The people</h2>
        {WOUNDS_STORY.characters.map((person) => (
          <div key={person.name} className="mt-4">
            <h3 className="text-sm font-bold text-tg-blue-deep">
              {person.name} — {person.role}
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-slate-700">
              {person.detail}
            </p>
          </div>
        ))}
      </div>

      <div className="card mt-6">
        <h2 className="section-title">The themes</h2>
        {WOUNDS_STORY.themes.map((theme) => (
          <div key={theme.title} className="mt-4">
            <h3 className="text-sm font-bold text-tg-blue-deep">
              {theme.title}
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-slate-700">
              {theme.text}
            </p>
          </div>
        ))}
      </div>

      <div className="mt-6 flex flex-wrap gap-2">
        <Link
          href="/practice?subject=wounds-to-wings"
          className="btn btn-primary btn-sm"
        >
          Practise the questions &rarr;
        </Link>
      </div>
    </div>
  );
}
