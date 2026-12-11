"use client";

import { useEffect, useState } from "react";
import LockedLink from "@/components/LockedLink";
import { isExamActive, subscribeExamActive } from "@/lib/examLock";

/**
 * Footer navigation. While a student is taking a test — a mock exam
 * or a practice session — the exam room sets the exam-active flag
 * (see examLock), and this navigation is not rendered at all, so a
 * student mid-test cannot tap away from it. As soon as the test
 * ends, the flag clears and the links come back.
 */
export default function FooterNav() {
  // Read the flag on first render, so the navigation starts hidden
  // when the exam page is already running; the subscription below
  // keeps it in step afterwards.
  const [locked, setLocked] = useState(() => isExamActive());

  useEffect(() => subscribeExamActive(setLocked), []);

  if (locked) {
    return null;
  }

  return (
    <nav
      className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm font-semibold text-slate-600"
      aria-label="Footer navigation"
    >
      <LockedLink href="/mock" className="transition-colors hover:text-tg-blue-deep">
        Mock exam
      </LockedLink>
      <LockedLink href="/practice" className="transition-colors hover:text-tg-blue-deep">
        Practise by subject
      </LockedLink>
      <LockedLink href="/" className="transition-colors hover:text-tg-blue-deep">
        Home
      </LockedLink>
      <LockedLink href="/privacy" className="transition-colors hover:text-tg-blue-deep">
        Privacy
      </LockedLink>
    </nav>
  );
}
