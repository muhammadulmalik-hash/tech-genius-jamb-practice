import type { Metadata } from "next";
import Link from "next/link";
import JsonLd from "@/components/JsonLd";
import MockPicker from "@/components/MockPicker";
import FaqAccordion from "@/components/FaqAccordion";
import { HOME_SEO, faqJsonLd, pageMetadata, softwareApplicationJsonLd } from "@/lib/seo";
import { getCurrentUser } from "@/lib/auth";
import { hasActiveSubscription } from "@/lib/subscription";
import LevelCheckCard from "@/components/LevelCheckCard";
import NewUserTips from "@/components/NewUserTips";

export const metadata: Metadata = pageMetadata(HOME_SEO);

export default async function HomePage() {
  const user = await getCurrentUser();
  // The level-check hook is for non-subscribers only: a
  // subscriber never sees it.
  const showLevelCheck = !user || !(await hasActiveSubscription(user.id));

  return (
    <div>
      <JsonLd data={softwareApplicationJsonLd()} />
      <JsonLd data={faqJsonLd()} />

      {/* Hero */}
      <section className="hero-gradient rounded-[2rem] px-5 py-9 sm:px-10 text-white shadow-[var(--shadow-hero)] sm:px-10 sm:py-14">
        <p className="eyebrow !text-sky-200">JAMB CBT practice</p>
        <h1 className="mt-3 max-w-2xl text-[2.1rem] font-black leading-[1.05] tracking-[-0.04em] sm:text-5xl">
          Practise JAMB the way you will sit it.
        </h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-sky-100">
          A full mock exam built from real JAMB past questions — Use of English plus any
          3 subjects, 180 questions in 2 hours, scored out of 400 — or practise one subject at a
          time with answers and explanations. Your subjects are auto-selected from your course, and
          your progress is saved to your account.
        </p>
        <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          {user ? (
            <Link href="/mock" className="btn bg-white !text-tg-blue-deep hover:bg-tg-mist">
              Take a mock exam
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
      </section>

      {user && (
        <NewUserTips
          userId={user.id}
          firstName={user.name.split(/\s+/)[0]}
          variant="home"
        />
      )}

      {showLevelCheck && <LevelCheckCard signedIn={user !== null} />}

      {/* Mock exam setup */}
      <section id="mock-exam" className="card mt-6 scroll-mt-24 sm:mt-8">
        <p className="eyebrow">Mock exam</p>
        <h2 className="section-title mt-1">Sit a full JAMB mock — 180 questions, 2 hours</h2>
        <div className="mt-4">
          <MockPicker />
        </div>
      </section>

      {/* WAEC / GCE */}
      <section className="card mt-6 sm:mt-8">
        <p className="eyebrow">WAEC / GCE</p>
        <h2 className="section-title mt-1">Past questions by subject and year</h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
          Take a real WAEC paper as a practice test — pick a subject and a year, answer the
          paper, and review every question with a worked solution.
        </p>
        <div className="mt-4">
          <Link href="/waec" className="btn btn-primary">
            WAEC / GCE past questions →
          </Link>
        </div>
      </section>

      {/* How it works */}
      <section className="card mt-6 sm:mt-8">
        <p className="eyebrow">How it works</p>
        <h2 className="section-title mt-1">Three steps, then practise</h2>
        <ol className="mt-5 grid gap-3 text-sm leading-relaxed text-slate-700 sm:grid-cols-3">
          <li className="rounded-2xl border border-blue-100 bg-[#f7fbff] p-4">
            <strong className="text-tg-blue-deep">1. Create your account.</strong> Email and
            password — your profile, course and progress live in your account.
          </li>
          <li className="rounded-2xl border border-blue-100 bg-[#f7fbff] p-4">
            <strong className="text-tg-blue-deep">2. Pick your course.</strong>{" "}
            We show you the compulsory O-level subjects and the JAMB combination, and auto-select
            the subjects you should practise.
          </li>
          <li className="rounded-2xl border border-blue-100 bg-[#f7fbff] p-4">
            <strong className="text-tg-blue-deep">3. Start practising.</strong> Full
            180-question mocks and practice by subject, with your scores saved.
          </li>
        </ol>
      </section>

      {/* FAQ */}
      <section className="mt-8">
        <p className="eyebrow">Questions</p>
        <h2 className="section-title mt-1">Frequently asked questions</h2>
        <div className="mt-4">
          <FaqAccordion />
        </div>
      </section>
    </div>
  );
}
