import type { Metadata } from "next";
import Link from "next/link";
import JsonLd from "@/components/JsonLd";
import MockPicker from "@/components/MockPicker";
import { FAQ_ITEMS, HOME_SEO, faqJsonLd, pageMetadata, softwareApplicationJsonLd } from "@/lib/seo";
import { SUBJECTS } from "@/lib/jamb";
import { loadAllBanks } from "@/lib/questions";
import { loadCourses } from "@/lib/courses.server";
import { getCurrentUser } from "@/lib/auth";
import { getActiveSubscription } from "@/lib/subscription";
import { formatNaira, getMonthlyPriceNgn } from "@/lib/pricing";

export const metadata: Metadata = pageMetadata(HOME_SEO);

export default async function HomePage() {
  const banks = await loadAllBanks();
  const bankCounts: Record<string, number> = Object.fromEntries(
    SUBJECTS.map((s) => [s.slug, banks[s.slug].length]),
  );
  const courses = await loadCourses();
  const courseCount = courses.length;
  const user = await getCurrentUser();
  const subscribed = user ? await getActiveSubscription(user.id) : null;
  const price = getMonthlyPriceNgn();

  return (
    <div>
      <JsonLd data={softwareApplicationJsonLd()} />
      <JsonLd data={faqJsonLd()} />

      {/* Hero */}
      <section className="hero-gradient rounded-3xl px-6 py-10 text-white shadow-[var(--shadow-hero)] sm:px-10 sm:py-14">
        <p className="eyebrow !text-sky-200">JAMB CBT practice — ₦3,000/month</p>
        <h1 className="mt-2 max-w-2xl text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">
          Practise JAMB the way you will sit it.
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-sky-100">
          A full mock exam — English plus any 3 subjects, 180 questions in 2 hours, scored out of
          400 — or practise one subject at a time with answers and explanations. Your subjects are
          auto-selected from your course, and your progress is saved to your account.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          {subscribed ? (
            <Link href="/mock" className="btn bg-white !text-tg-blue-deep hover:bg-tg-mist">
              Take a mock exam
            </Link>
          ) : user ? (
            <Link href="/subscribe" className="btn bg-white !text-tg-blue-deep hover:bg-tg-mist">
              Subscribe — {formatNaira(price)}/month
            </Link>
          ) : (
            <Link href="/signup" className="btn bg-white !text-tg-blue-deep hover:bg-tg-mist">
              Create your account
            </Link>
          )}
          <Link href="/practice" className="btn border border-white/60 text-white hover:bg-white/10">
            Practise by subject
          </Link>
        </div>
        <p className="mt-5 max-w-2xl text-sm leading-relaxed text-sky-100">
          <strong className="text-white">Original practice questions, not past papers.</strong>{" "}
          Every question here was written for practice in JAMB style, covering the NERDC syllabus.
          They are not real past JAMB questions and are never presented as such.
        </p>
      </section>

      {/* Mock exam setup */}
      <section id="mock-exam" className="card mt-8 scroll-mt-24">
        <p className="eyebrow">Mock exam</p>
        <h2 className="section-title mt-1">Sit a full JAMB mock — 180 questions, 2 hours</h2>
        {subscribed ? (
          <div className="mt-4">
            <MockPicker bankCounts={bankCounts} />
          </div>
        ) : (
          <div className="mt-4">
            <p className="text-sm leading-relaxed text-slate-600">
              Mock exams are for subscribers. Create an account, pick your course, and subscribe
              for {formatNaira(price)} per month.
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              {user ? (
                <Link href="/subscribe" className="btn btn-primary">
                  Subscribe — {formatNaira(price)}/month
                </Link>
              ) : (
                <Link href="/signup" className="btn btn-primary">
                  Create your account
                </Link>
              )}
              <Link href="/onboarding" className="btn btn-secondary">
                Pick my course
              </Link>
            </div>
          </div>
        )}
      </section>

      {/* Practice by subject */}
      <section className="mt-8">
        <p className="eyebrow">Practice by subject</p>
        <h2 className="section-title mt-1">Or practise one subject at a time</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {SUBJECTS.map((subject) => (
            <Link
              key={subject.slug}
              href={`/practice?subject=${subject.slug}`}
              className="card !p-5 transition-shadow hover:shadow-[var(--shadow-lift)]"
            >
              <p className="font-bold text-tg-blue-deep">{subject.name}</p>
              <p className="mt-1 text-sm text-slate-600">
                {bankCounts[subject.slug]} practice question
                {bankCounts[subject.slug] === 1 ? "" : "s"} ready
              </p>
              <p className="mt-2 text-sm font-bold text-tg-blue">Practise →</p>
            </Link>
          ))}
        </div>
      </section>

      {/* Score to beat */}
      <section className="card mt-8">
        <p className="eyebrow">Your target score</p>
        <h2 className="section-title mt-1">Know the score to beat</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Pick your course and we show you the minimum score to beat for it — a general guide
          drawn from published cut-off marks for that course, always with its admission year —
          plus the compulsory O-level subjects and the JAMB subject combination, then set up your
          practice subjects automatically. {courseCount} courses listed.
        </p>
        <Link href="/onboarding" className="btn btn-secondary mt-4">
          Find my course
        </Link>
      </section>

      {/* How it works */}
      <section className="card mt-8">
        <p className="eyebrow">How it works</p>
        <h2 className="section-title mt-1">Four steps, then practise</h2>
        <ol className="mt-4 space-y-3 text-sm leading-relaxed text-slate-700">
          <li>
            <strong className="text-tg-blue-deep">1. Create your account.</strong> Email and
            password — your profile, subscription and progress live in your account.
          </li>
          <li>
            <strong className="text-tg-blue-deep">2. Pick your course.</strong>{" "}
            We show you the score to beat, the compulsory O-level subjects and the JAMB combination,
            and auto-select the subjects you should practise.
          </li>
          <li>
            <strong className="text-tg-blue-deep">3. Subscribe — {formatNaira(price)} per month.</strong>{" "}
            Pay with Paystack, in Naira. Your access starts once the payment is verified.
          </li>
          <li>
            <strong className="text-tg-blue-deep">4. Practise while subscribed.</strong> Full
            180-question mocks and practice by subject, with your scores saved. When your month
            ends, renew to continue.
          </li>
        </ol>
      </section>

      {/* FAQ */}
      <section className="card mt-8">
        <p className="eyebrow">Questions</p>
        <h2 className="section-title mt-1">Frequently asked questions</h2>
        <div className="mt-4 space-y-4">
          {FAQ_ITEMS.map((item) => (
            <div key={item.question}>
              <h3 className="text-sm font-bold text-tg-blue-deep">{item.question}</h3>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">{item.answer}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
