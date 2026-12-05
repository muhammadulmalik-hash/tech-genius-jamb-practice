import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/gating";
import { createPaystackClient, getPaystackSecretKey } from "@/lib/paystack";
import { firstSearchParam } from "@/lib/searchParams";
import { grantSubscriptionFromPayment } from "@/lib/subscription";
import {
  sendSubscriptionReceiptOnce,
  subscriptionStartsAt,
} from "@/lib/subscriptionReceipt";
import { isSafeReturnPath } from "@/lib/returnPath";

export const metadata: Metadata = {
  title: "Payment Complete | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * The page Paystack returns the student to. The reference in the
 * address is verified with Paystack HERE, on the server — and the
 * subscription is granted only when that verification confirms a
 * successful ₦3,000 Naira payment. Reaching this page alone never
 * grants access.
 *
 * The `next` in the address is where the student goes back to —
 * the test they were in when they hit the paywall. Only a test
 * page (/mock or /practice) is accepted; anything else falls back
 * to /mock.
 */
export default async function SubscribeSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ reference?: string | string[]; next?: string | string[] }>;
}) {
  const params = await searchParams;
  const user = await requireUser("/subscribe/success");
  // Paystack appends `reference` to the return address, so a
  // repeated parameter arrives as an array — take the first value.
  const reference = firstSearchParam(params.reference);
  const nextParam = firstSearchParam(params.next);
  const next = isSafeReturnPath(nextParam) ? nextParam : "/mock";
  const secretKey = getPaystackSecretKey();

  let state: { ok: boolean; message: string; endsAt?: string; already?: boolean } = {
    ok: false,
    message: "No payment reference was given.",
  };
  if (!reference) {
    state = { ok: false, message: "No payment reference was given." };
  } else if (!secretKey) {
    state = { ok: false, message: "Payments are not set up yet — your payment could not be confirmed. Contact us with your payment reference." };
  } else {
    try {
      const verified = await createPaystackClient(secretKey).verifyPayment(reference);
      const result = await grantSubscriptionFromPayment(user.id, reference, verified);
      // Fresh grant only: a repeat confirmation must not re-send.
      // The receipt is best-effort — the subscription is already
      // granted, so a failed email never fails this page. Without
      // this, a payment confirmed here (rather than by the webhook
      // or the verify API) grants access but never emails a receipt.
      if (result.granted && !result.alreadyGranted && prisma) {
        try {
          await sendSubscriptionReceiptOnce(prisma, {
            reference,
            studentName: user.name,
            studentEmail: user.email,
            amountKobo: verified.amountKobo,
            startsAt: subscriptionStartsAt(result.endsAt),
            endsAt: result.endsAt,
            date: verified.paidAt ?? new Date(),
          });
        } catch (err) {
          console.error("subscription receipt: could not send receipt", err);
        }
      }
      state = result.granted
        ? {
            ok: true,
            message: result.alreadyGranted
              ? "This payment was already confirmed — your subscription is active."
              : "Your payment is confirmed — your subscription is active.",
            endsAt: result.endsAt.toISOString(),
            already: result.alreadyGranted,
          }
        : { ok: false, message: result.reason };
    } catch {
      state = {
        ok: false,
        message:
          "Your payment could not be confirmed right now — check your connection and try again. If the money left your account, your subscription will still be confirmed by our payment check; contact us with your payment reference if it is not active within an hour.",
      };
    }
  }

  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Payment {state.ok ? "confirmed" : "not confirmed"}</h1>
      </div>
      <div className="card mt-6">
        {state.ok ? (
          <>
            <p className="alert alert-ok">{state.message}</p>
            {state.endsAt && (
              <p className="mt-3 text-sm leading-relaxed text-slate-600">
                Your subscription runs until{" "}
                <strong>
                  {new Date(state.endsAt).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                  })}
                </strong>
                .
              </p>
            )}
            <div className="mt-4 flex flex-wrap gap-3">
              <Link href={next} className="btn btn-primary">
                {next.startsWith("/mock") ? "Continue your mock exam" : "Continue your practice"}
              </Link>
              <Link href="/mock" className="btn btn-secondary">
                Take a mock exam
              </Link>
              <Link href="/practice" className="btn btn-secondary">
                Practise by subject
              </Link>
              <Link href="/account" className="btn btn-ghost">
                My account
              </Link>
            </div>
          </>
        ) : (
          <>
            <p className="alert alert-error">{state.message}</p>
            {reference && (
              <p className="mt-3 text-sm text-slate-600">
                Payment reference: <span className="font-mono font-bold">{reference}</span>
              </p>
            )}
            <div className="mt-4 flex flex-wrap gap-3">
              <Link
                href={`/subscribe?next=${encodeURIComponent(next)}`}
                className="btn btn-primary"
              >
                Try again
              </Link>
              <Link href="/account" className="btn btn-secondary">
                My account
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
