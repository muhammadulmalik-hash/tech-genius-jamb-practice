import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/gating";
import { createPaystackClient, getPaystackSecretKey } from "@/lib/paystack";
import { firstSearchParam } from "@/lib/searchParams";
import { grantSubscriptionFromPayment } from "@/lib/subscription";
import { sendSubscriptionReceiptOnce } from "@/lib/subscriptionReceipt";

export const metadata: Metadata = {
  title: "Centre Seats Payment | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/** Paystack return for a centre-seat purchase. Verified on the
 * server; seats are created only on confirmed payment. */
export default async function CentreSeatsSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ reference?: string | string[] }>;
}) {
  const user = await requireUser("/centre/seats/success");
  const reference = firstSearchParam((await searchParams).reference);
  const secretKey = getPaystackSecretKey();
  let ok = false;
  let message = "No payment reference was given.";
  if (reference && secretKey) {
    try {
      const verified = await createPaystackClient(secretKey).verifyPayment(reference);
      const result = await grantSubscriptionFromPayment(user.id, reference, verified);
      if (result.granted) {
        ok = true;
        message = result.alreadyGranted
          ? "This payment was already confirmed — your seats are on your dashboard."
          : `Payment confirmed — ${result.planLabel}. Seats are ready on your dashboard; students consume one each when they join.`;
        if (!result.alreadyGranted && prisma) {
          await sendSubscriptionReceiptOnce(prisma, {
            reference,
            studentName: user.name,
            studentEmail: user.email,
            amountKobo: verified.amountKobo,
            startsAt: result.startsAt,
            planLabel: result.planLabel,
            endsAt: result.endsAt,
            date: verified.paidAt ?? new Date(),
          }).catch(() => undefined);
        }
      } else message = result.reason;
    } catch {
      message = "Your payment could not be confirmed right now. If money left your account, it will still be confirmed by our payment check.";
    }
  } else if (reference) message = "Payments are not set up yet — contact us with your payment reference.";
  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Payment {ok ? "confirmed" : "not confirmed"}</h1>
      </div>
      <div className="card mt-6">
        <p className={ok ? "alert alert-ok" : "alert alert-error"}>{message}</p>
        <p className="mt-4">
          <Link href="/centre" className="btn btn-primary">Back to centre dashboard</Link>
        </p>
      </div>
    </div>
  );
}
