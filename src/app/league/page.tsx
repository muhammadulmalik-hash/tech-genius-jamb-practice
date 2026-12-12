import type { Metadata } from "next";
import LeagueClient from "@/components/LeagueClient";
import { requireUser } from "@/lib/gating";

export const metadata: Metadata = {
  title: "Saturday Mock League | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * Saturday Mock League: one timed national mock every
 * Saturday, same paper for everyone, raw + improvement
 * leaderboards. No cash prizes.
 */
export default async function LeaguePage() {
  const user = await requireUser("/league");
  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Saturday Mock League</h1>
      </div>
      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
        Every Saturday, one real-format mock — same paper for everyone, shuffled per student,
        one attempt. Top the score board, or top the most-improved board.
      </p>
      <LeagueClient defaultSubjects={user.jambSubjects} />
    </div>
  );
}
