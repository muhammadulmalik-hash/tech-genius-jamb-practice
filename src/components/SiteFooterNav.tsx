"use client";

import { useEffect, useState } from "react";
import LockedLink from "./LockedLink";
import { getExamKind, subscribeExamKind, type ExamKind } from "@/lib/examLock";

/**
 * The footer navigation.
 *
 * While a student is taking a mock exam or a practice session,
 * the links go numb through LockedLink (see examLock), as
 * before. While a WAEC test is on, they go further: the whole
 * navigation is not rendered at all — nothing in the footer can
 * be tapped away from the test — until the student submits.
 * As soon as the test ends, the flag clears and the links come
 * back. The rest of the footer (the name, the motto, the
 * contact address) is not a link and stays put.
 */
export default function SiteFooterNav() {
  // Read the flag on first render, so the navigation starts
  // gone when the exam page is already running; the
  // subscription below keeps it in step afterwards.
  const [kind, setKind] = useState<ExamKind | null>(() => getExamKind());

  useEffect(() => subscribeExamKind(setKind), []);

  if (kind === "waec") return null;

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
