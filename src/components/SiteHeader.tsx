"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { JAMB_LOGO_URL } from "@/lib/seo";
import { getExamKind, isExamActive, subscribeExamActive, subscribeExamKind, type ExamKind } from "@/lib/examLock";

const linkClass =
  "rounded-full px-3.5 py-2 text-sm font-semibold text-tg-blue-deep transition-colors hover:bg-tg-mist";
const disabledClass = "rounded-full px-3.5 py-2 text-sm font-semibold text-slate-400";

/**
 * Site header. While a student is taking a test — a mock exam or a
 * practice session — the exam room sets the exam-active flag (see
 * examLock), and this header locks its navigation: the logo and the
 * page links become plain text, and a note naming the test in
 * progress is shown instead. The student cannot open another page
 * mid-test. As soon as the test ends, the flag clears and the links
 * come back. While a WAEC test is on, the links go further than
 * numb: they are not rendered at all — only the "WAEC test in
 * progress" note is shown — until the student submits.
 */
export default function SiteHeader({ signedIn }: { signedIn: boolean }) {
  // Read the flag on first render, so the header starts locked when
  // the exam page is already running; the subscriptions below keep
  // it in step afterwards.
  const [locked, setLocked] = useState(() => isExamActive());
  const [kind, setKind] = useState<ExamKind | null>(() => getExamKind());

  useEffect(() => subscribeExamActive(setLocked), []);
  useEffect(() => subscribeExamKind(setKind), []);

  const brand = (
    <>
      <Image
        src="https://tech-genius-cbt.vercel.app/images/tech-genius-logo.jpg"
        alt="Tech Genius logo"
        width={48}
        height={48}
        className="h-11 w-11 rounded-xl bg-white object-contain shadow-sm ring-1 ring-slate-200"
      />
      <Image
        src={JAMB_LOGO_URL}
        alt="JAMB logo"
        width={48}
        height={48}
        className="h-11 w-11 rounded-xl bg-white object-contain shadow-sm ring-1 ring-slate-200"
      />
      <span className="leading-tight">
        <span className="block text-[17px] font-extrabold tracking-tight text-tg-blue-deep">Tech Genius JAMB Practice</span>
        <span className="block text-[11px] font-bold uppercase tracking-[0.12em] text-tg-blue">
          Technology. Innovation. Excellence.
        </span>
      </span>
    </>
  );

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
        {locked ? (
          <span className="flex items-center gap-3" aria-disabled="true">
            {brand}
          </span>
        ) : (
          <Link href="/" className="flex items-center gap-3">
            {brand}
          </Link>
        )}
        <nav className="flex flex-wrap items-center gap-1 text-sm font-medium" aria-label="Site navigation">
          {locked ? (
            kind === "waec" ? (
              // A WAEC test: the links are gone, not rendered at
              // all — only the note naming the test in progress.
              // Nothing here can be tapped away from the test.
              <span className="rounded-full bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-900 ring-1 ring-amber-200">
                WAEC test in progress
              </span>
            ) : (
              <>
                <span className={disabledClass} aria-disabled="true">
                  Mock exam
                </span>
                <span className={disabledClass} aria-disabled="true">
                  Practise by subject
                </span>
                <span className="rounded-full bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-900 ring-1 ring-amber-200">
                  {kind === "practice" ? "Practice in progress" : "Mock exam in progress"}
                </span>
              </>
            )
          ) : (
            <>
              <Link href="/mock" className={linkClass}>
                Mock exam
              </Link>
              <Link href="/practice" className={linkClass}>
                Practise by subject
              </Link>
              {signedIn ? (
                <Link href="/account" className="btn btn-primary btn-sm ml-1">
                  My account
                </Link>
              ) : (
                <Link href="/signin" className="btn btn-primary btn-sm ml-1">
                  Sign in
                </Link>
              )}
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
