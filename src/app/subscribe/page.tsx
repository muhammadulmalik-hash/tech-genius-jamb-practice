import type { Metadata } from "next";
import Link from "next/link";
import PlanPicker from "@/components/PlanPicker";
import { requireUser } from "@/lib/gating";
import { getActiveSubscription, getLatestSubscription } from "@/lib/subscription";
import { getPaystackSecretKey } from "@/lib/paystack";
import { planById, planCheckoutPath } from "@/lib/pricing";
import { pageMetadata } from "@/lib/seo";

/**
 * The subscribe page is NOT a public page: it is reached only
 * from the dashboard and the mid-test paywall, so it is kept out
 * of search results and out of the sitemap. Plan prices appear
 * here — and on the paywall/dashboard — and nowhere public.
 */
export const metadata: Metadata = {
  ...pageMetadata({
    title: "Subscribe — Choose Your Plan | Tech Genius JAMB Practice",
    description:
      "Choose a Tech Genius JAMB Practice plan: full 180-question mock exams, practice by subject and WAEC/GCE past papers, with your progress saved to your account.",
    path: "/subscribe",
  }),
  robots: { index: false, follow: false },
};

export default async function SubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; plan?: string }>;
}) {
  const params = await searchParams;
  const next = params.next ?? "/mock";
  // Plan deep link (e.g. from an email): /subscribe?plan=week goes
  // straight to that plan's checkout. An unknown plan id is ignored
  // and the normal picker shows — never a silent different plan.
  const deepPlan = planById(params.plan);
  const user = await requireUser(deepPlan ? planCheckoutPath(deepPlan.id) : "/subscribe");
  const active = await getActiveSubscription(user.id);
  const latest = active ?? (await getLatestSubscription(user.id));
  const paymentsReady = Boolean(getPaystackSecretKey());

  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Subscribe to practise</h1>
      </div>

      <div className="card mt-6">
        {active ? (
          <>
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
              Extending adds the plan&rsquo;s days onto the end of your current subscription —
              no days are lost by paying early.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link href="/mock" className="btn btn-primary">
                Take a mock exam
              </Link>
              <Link href="/practice" className="btn btn-secondary">
                Practise by subject
              </Link>
            </div>
            <p className="mt-6 text-sm font-bold text-slate-700">Want to extend it? Choose a plan:</p>
          </>
        ) : (
          <>
            <p className="eyebrow">Choose your plan</p>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Every plan gives full access — only the price and duration differ. Start with a
              week, or save with a term or the admission year.
            </p>
            <ul className="mt-4 space-y-2 text-sm leading-relaxed text-slate-700">
              <li>✓ Full JAMB mock exams — 180 questions, 2 hours, scored out of 400</li>
              <li>✓ Practice by subject and topic, with answers and explanations</li>
              <li>✓ WAEC/GCE past papers and Wounds to Wings chapter practice</li>
              <li>✓ Offline packs, flashcards, and progress saved to your account</li>
              <li>✓ Sign in on any phone — change your phone, keep your access</li>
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
          </>
        )}

        {paymentsReady ? (
          <>
            <PlanPicker
              endpoint="/api/subscribe/initialize"
              next={next}
              defaultPlanId={deepPlan?.id}
              autoStart={Boolean(deepPlan)}
              verb={active ? "Extend subscription" : latest ? "Renew subscription" : "Pay with Paystack"}
            />
          </>
        ) : (
          <p className="alert alert-warn mt-4">
            Payments are not set up yet — try again later.
          </p>
        )}

        {!active && (
          <p className="mt-4 text-sm text-slate-600">
            Already subscribed on another device?{" "}
            <Link href={next} className="font-bold text-tg-blue underline">
              Continue practising
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}
