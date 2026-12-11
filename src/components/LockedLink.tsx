"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { isExamActive, subscribeExamActive } from "@/lib/examLock";

/**
 * A link that disappears while an exam is on.
 *
 * While a student is taking a mock exam or a practice session, the
 * exam room sets the exam-active flag (see examLock), and this link
 * renders nothing at all — same hiding as the site header in
 * SiteHeader, so a student mid-exam cannot tap away through the
 * footer, to another subject, or to change their course. As soon as
 * the exam ends, the flag clears and the link comes back. The
 * paywall card's own Subscribe link is a plain Link, not this one,
 * so leaving to subscribe still works while the exam is on.
 */
export default function LockedLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  // Read the flag on first render, so the link starts locked when
  // the exam page is already running; the subscription below keeps
  // it in step afterwards.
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
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}
