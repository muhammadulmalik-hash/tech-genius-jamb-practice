import Link from "next/link";

/**
 * The check-your-level hook card. Rendered ONLY for
 * non-subscribers (the pages check; a subscriber never sees
 * it): a signed-in student goes straight to the check, a
 * visitor signs in first and lands on it. No price here — the
 * price lives at the paywall, as everywhere on the public site.
 */
export default function LevelCheckCard({ signedIn }: { signedIn: boolean }) {
  return (
    <section className="card mt-8">
      <p className="eyebrow">Check your JAMB level</p>
      <h2 className="section-title mt-1">
        10 questions. Your projected score. Your weakest topic.
      </h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
        Answer the designed first 10 questions of a full mock — Use of English
        plus your 3 subjects — and see the score you are heading for and the
        topic costing you the most marks.
      </p>
      <Link
        href={
          signedIn
            ? "/check-your-level"
            : `/signin?next=${encodeURIComponent("/check-your-level")}`
        }
        className="btn btn-primary mt-4"
      >
        Check my level
      </Link>
    </section>
  );
}
