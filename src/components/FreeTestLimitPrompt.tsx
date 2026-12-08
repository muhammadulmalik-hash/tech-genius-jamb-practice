import Link from "next/link";
import { formatNaira } from "@/lib/pricing";

/**
 * The subscribe prompt shown when an unpaid student has used
 * up their free tests (see FREE_TEST_LIMIT in
 * src/lib/freeTestLimit): the same subscribe prompt the exam
 * room shows at the 10-answer paywall, with the same
 * destination — the subscribe page, which brings the student
 * back to this test afterwards (see ?next=). Tests already
 * started are not affected: resuming one never counts towards
 * the limit, so the student can still finish any test they
 * started.
 */
export default function FreeTestLimitPrompt({
  returnUrl,
  priceNgn,
}: {
  returnUrl: string;
  priceNgn: number;
}) {
  return (
    <div className="card mt-6">
      <p className="eyebrow">Full usage</p>
      <h2 className="section-title mt-1">You have used your 5 free tests</h2>
      <p className="mt-3 text-sm leading-relaxed text-slate-600">
        Subscribe for full usage — {formatNaira(priceNgn)} per month — to start another test.
        Your free tests are saved in your account, and you can still resume any test you already
        started.
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Link
          href={`/subscribe?next=${encodeURIComponent(returnUrl)}`}
          className="btn btn-primary"
        >
          Subscribe for full usage — {formatNaira(priceNgn)}/month
        </Link>
        <Link href={returnUrl} className="btn btn-secondary">
          I have subscribed — start my test
        </Link>
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Tests you already started are not affected — you can resume them and finish them.
      </p>
    </div>
  );
}
