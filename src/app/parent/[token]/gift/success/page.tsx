import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { resolveParentGiftBeneficiary } from "@/lib/parentLink";
import { createPaystackClient, getPaystackSecretKey } from "@/lib/paystack";
import { firstSearchParam } from "@/lib/searchParams";
import { grantSubscriptionFromPayment } from "@/lib/subscription";
import { sendSubscriptionReceiptOnce, subscriptionStartsAt } from "@/lib/subscriptionReceipt";
export const metadata: Metadata = { title: "Gift Payment | Tech Genius JAMB Practice", robots: { index: false, follow: false } };
/** Guest return from Paystack. Token must still resolve, payment
 * must belong to that token's student, and Paystack must verify
 * ₦3,000+ NGN success before any grant. */
export default async function ParentGiftSuccessPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ reference?: string | string[] }> }) {
  const { token } = await params;
  const reference = firstSearchParam((await searchParams).reference);
  const beneficiary = await resolveParentGiftBeneficiary(token);
  let ok = false; let message = "This progress link is not available."; let endsAt: Date | null = null;
  if (beneficiary && reference && prisma && getPaystackSecretKey()) {
    const payment = await prisma.payment.findUnique({ where: { reference }, select: { userId: true } });
    if (!payment || payment.userId !== beneficiary.userId) message = "That payment does not belong to this student.";
    else {
      try {
        const verified = await createPaystackClient(getPaystackSecretKey()!).verifyPayment(reference);
        const result = await grantSubscriptionFromPayment(beneficiary.userId, reference, verified);
        if (result.granted) {
          ok = true; endsAt = result.endsAt;
          message = result.alreadyGranted ? `This payment was already confirmed — ${beneficiary.studentFirstName}'s subscription is active.` : `Payment confirmed — ${beneficiary.studentFirstName}'s subscription is active.`;
          if (!result.alreadyGranted) await sendSubscriptionReceiptOnce(prisma, { reference, studentName: beneficiary.studentName, studentEmail: beneficiary.studentEmail, amountKobo: verified.amountKobo, startsAt: subscriptionStartsAt(result.endsAt), endsAt: result.endsAt, date: verified.paidAt ?? new Date() }).catch(() => undefined);
        } else message = result.reason;
      } catch { message = "Your payment could not be confirmed right now. If money left your account, it will still be confirmed by our payment check."; }
    }
  } else if (beneficiary && !reference) message = "No payment reference was given.";
  return <div><div className="page-heading-panel"><h1 className="page-title">Payment {ok ? "confirmed" : "not confirmed"}</h1></div>
    <div className="card mt-6"><p className={ok ? "alert alert-ok" : "alert alert-error"}>{message}</p>
    {endsAt && <p className="mt-3 text-sm text-slate-600">Subscription runs until <strong>{endsAt.toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric"})}</strong>.</p>}
    <p className="mt-4"><Link href={`/parent/${token}`} className="btn btn-primary">Back to progress</Link></p></div></div>;
}
