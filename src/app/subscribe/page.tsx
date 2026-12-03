import type { Metadata } from "next";
import Link from "next/link";
import SubscribeButton from "@/components/SubscribeButton";
import { requireUser } from "@/lib/gating";
import { getActiveSubscription, getLatestSubscription } from "@/lib/subscription";
import { formatNaira, getMonthlyPriceNgn, SUBSCRIPTION_DAYS } from "@/lib/pricing";
import { getPaystackSecretKey } from "@/lib/paystack";
import { pageMetadata } from "@/lib/seo";

/**
 * The subscribe page is NOT a public page: it is reached only
 * from the dashboard and the mid-test paywall, so it is kept out
 * of search results and out of the sitemap (see PUBLIC_PAGES in
 * ./lib/seo). The price appears here — and on the paywall — and
 * nowhere else on the site.
 */
export const metadata: Metadata = {
  ...pageMetadata({
    title: "Subscribe — ₦3,000/Month JAMB Practice | Tech Genius",
    description:
      "Subscribe to Tech Genius JAMB Practice for ₦3,000 per month: full 180-question mock exams and practice by subject, with your progress saved to your account.",
    path: "/subscribe",
  }),
  robots: { index: false, follow: false },
};

export default async function SubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const next = params.next ?? "/mock";
  const user = await requireUser("/subscribe");
  const active = await getActiveSubscription(user.id);
  const latest = active ?? (await getLatestSubscription(user.id));
  const price = getMonthlyPriceNgn();
  const paymentsReady = Boolean(getPaystackSecretKey());

  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Subscribe to practise</h1>
      </div>

      {active ? (
        <div className="card mt-6">
          <p className="alert alert-ok">
            You are subscribed until{" "}
            {active.endsAt.toLocaleDateString("en-GB", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
            .
          </p>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            Extending adds 30 days onto the end of your current subscription — extend now and
            your access will run until{" "}
            {new Date(
              active.endsAt.getTime() + SUBSCRIPTION_DAYS * 24 * 60 * 60 * 1000,
            ).toLocaleDateString("en-GB", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
            .
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link href="/mock" className="btn btn-primary">
              Take a mock exam
            </Link>
            <Link href="/practice" className="btn btn-secondary">
              Practise by subject
            </Link>
          </div>
          <p className="mt-4 text-sm text-slate-600">Want to extend it?</p>
          {paymentsReady ? (
            <SubscribeButton
              label={`Extend subscription — ${formatNaira(price)} for 30 days`}
              next={next}
            />
          ) : (
            <p className="alert alert-warn mt-4">
              Payments are not set up yet — try again later.
            </p>
          )}
        </div>
      ) : (
        <div className="card mt-6">
          <p className="eyebrow">Monthly subscription</p>
          <p className="mt-2 text-4xl font-extrabold tracking-tight text-tg-blue-deep">
            {formatNaira(price)}
            <span className="text-lg font-bold text-slate-500"> / month</span>
          </p>
          <ul className="mt-4 space-y-2 text-sm leading-relaxed text-slate-700">
            <li>✓ Full JAMB mock exams — 180 questions, 2 hours, scored out of 400</li>
            <li>✓ Practice by subject, with answers and explanations</li>
            <li>✓ Your JAMB subjects auto-selected from your course</li>
            <li>✓ Progress saved to your account — mock history and per-subject scores</li>
            <li>✓ Cancel anytime by not renewing — access runs until your paid month ends</li>
          </ul>
          {latest && (
            <p className="alert alert-warn mt-4">
              Your last subscription ended on{" "}
              {latest.endsAt.toLocaleDateString("en-GB", {
                day: "numeric",
                month: "long",
                year: "numeric",
              })}
              . Renew to keep practising.
            </p>
          )}
          {user.jambSubjects.length === 0 && (
            <p className="alert alert-info mt-4">
              You have not picked your course yet.{" "}
              <Link href="/onboarding" className="font-bold underline">
                Set them up first
              </Link>{" "}
              so your JAMB subjects are auto-selected — or subscribe now and set them up later.
            </p>
          )}
          {paymentsReady ? (
            <>
              <SubscribeButton
                label={
                  latest
                    ? `Renew subscription — ${formatNaira(price)} for 30 days`
                    : `Pay ${formatNaira(price)} with Paystack`
                }
                next={next}
              />
              <p className="mt-2 text-xs text-slate-500">
                Charged in Naira. Your access starts only after the payment is verified — you
                will be taken back here once it is confirmed.
              </p>
            </>
          ) : (
            <p className="alert alert-warn mt-4">
              Payments are not set up yet — try again later.
            </p>
          )}
          <p className="mt-4 text-sm text-slate-600">
            Already subscribed on another device?{" "}
            <Link href={next} className="font-bold text-tg-blue underline">
              Continue practising
            </Link>
          </p>
        </div>
      )}
    </div>
  );
}
