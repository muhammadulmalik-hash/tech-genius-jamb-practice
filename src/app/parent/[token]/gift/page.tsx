import type { Metadata } from "next";
import Link from "next/link";
import ParentGiftForm from "@/components/ParentGiftForm";
import { resolveParentGiftBeneficiary } from "@/lib/parentLink";
import { getActiveSubscription } from "@/lib/subscription";
import { formatNaira, getMonthlyPriceNgn } from "@/lib/pricing";
import { getPaystackSecretKey } from "@/lib/paystack";
export const metadata: Metadata = { title: "Gift a Subscription | Tech Genius JAMB Practice", robots: { index: false, follow: false } };
export default async function ParentGiftPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const beneficiary = await resolveParentGiftBeneficiary(token);
  if (!beneficiary) return <div className="card mt-6"><h1 className="section-title">This progress link is not available</h1><p className="mt-3 text-sm text-slate-600">Ask your child to create a fresh parent progress link from their account page.</p></div>;
  const active = await getActiveSubscription(beneficiary.userId);
  const price = getMonthlyPriceNgn();
  return <div>
    <div className="page-heading-panel"><h1 className="page-title">Gift or extend {beneficiary.studentFirstName}&rsquo;s subscription</h1></div>
    <div className="card mt-6">
      <p className="text-4xl font-extrabold text-tg-blue-deep">{formatNaira(price)}<span className="text-lg text-slate-500"> / 30 days</span></p>
      <p className="mt-3 text-sm leading-relaxed text-slate-600">{active ? `${beneficiary.studentFirstName} is subscribed until ${active.endsAt.toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric"})}. This payment adds 30 days after that date.` : `This payment starts 30 days of full practice for ${beneficiary.studentFirstName}.`}</p>
      {getPaystackSecretKey() ? <ParentGiftForm token={token} studentFirstName={beneficiary.studentFirstName} priceDisplay={formatNaira(price)} /> : <p className="alert alert-warn mt-4">Payments are not set up yet — try again later.</p>}
      <p className="mt-4"><Link href={`/parent/${token}`} className="font-bold text-tg-blue underline">Back to progress</Link></p>
    </div>
  </div>;
}
