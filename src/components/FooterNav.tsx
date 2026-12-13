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

  useEffect(() => {
    // Sync with the flag as it stands now, then subscribe: on a
    // fresh page load (or a refresh that restores a test) the exam
    // room sits earlier in the layout than the footer, so its
    // effect sets the flag before this one subscribes — without
    // this re-read the change event is missed and the links stay
    // visible for the whole test.
    setLocked(isExamActive());
    return subscribeExamActive(setLocked);
  }, []);

  if (locked) {
    return null;
  }

  return (
    <nav
      className="flex flex-wrap items-center justify-center gap-2 text-sm font-semibold"
      aria-label="Footer navigation"
    >
      <LockedLink href="/mock" className="rounded-xl bg-tg-cream px-3.5 py-2 text-tg-blue-deep ring-1 ring-orange-100 transition-colors hover:bg-tg-mist">
        Mock exam
      </LockedLink>
      <LockedLink href="/practice" className="rounded-xl bg-tg-cream px-3.5 py-2 text-tg-blue-deep ring-1 ring-orange-100 transition-colors hover:bg-tg-mist">
        Practise by subject
      </LockedLink>
      <LockedLink href="/" className="rounded-xl bg-tg-cream px-3.5 py-2 text-tg-blue-deep ring-1 ring-orange-100 transition-colors hover:bg-tg-mist">
        Home
      </LockedLink>
      <LockedLink href="/privacy" className="rounded-xl bg-tg-cream px-3.5 py-2 text-tg-blue-deep ring-1 ring-orange-100 transition-colors hover:bg-tg-mist">
        Privacy
      </LockedLink>
    </nav>
  );
}
