import type { Metadata } from "next";
import {
  benefitOptOutSecret,
  verifyBenefitOptOutToken,
} from "@/lib/benefitEmail";

/**
 * Unsubscribe confirmation for benefit emails — reached only
 * from the signed link in those emails, deliberately not linked
 * from anywhere on the site and not indexed. The page itself
 * changes nothing: the student confirms with the button, which
 * POSTs to /api/subscribe/benefit-opt-out. That way a mail
 * scanner prefetching the link cannot opt anyone out.
 */
export const metadata: Metadata = {
  title: "Stop benefit emails | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ u?: string; t?: string }>;
}) {
  const { u = "", t = "" } = await searchParams;
  const valid = verifyBenefitOptOutToken(u, t, benefitOptOutSecret());

  return (
    <div>
      <div className="page-heading-panel">
        <p className="eyebrow">Tech Genius JAMB Practice</p>
        <h1 className="page-title mt-1">Stop benefit emails</h1>
      </div>

      <div className="card mt-6">
        {valid ? (
          <>
            <p className="text-sm leading-relaxed text-slate-700">
              Confirm below and we will stop sending you benefit emails
              about what subscribing unlocks. Your account stays exactly
              as it is, and important account emails (like verification
              codes and receipts) will still reach you.
            </p>
            <form
              method="post"
              action={`/api/subscribe/benefit-opt-out?u=${encodeURIComponent(u)}&t=${encodeURIComponent(t)}`}
              className="mt-5"
            >
              <button type="submit" className="btn-primary">
                Stop these emails
              </button>
            </form>
          </>
        ) : (
          <p className="text-sm leading-relaxed text-slate-700">
            This unsubscribe link could not be verified. Please use the
            link in the most recent benefit email, or write to us at{" "}
            <a href="mailto:techgenius872@gmail.com">
              techgenius872@gmail.com
            </a>{" "}
            and we will stop the emails for you.
          </p>
        )}
      </div>
    </div>
  );
}
