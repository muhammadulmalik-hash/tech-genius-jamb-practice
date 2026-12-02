import type { Metadata } from "next";
import MistakesRoom from "@/components/MistakesRoom";

export const metadata: Metadata = {
  title: "Retry your mistakes | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * Retry your mistakes — the review room for the questions a
 * student got wrong or left unanswered. The questions come from
 * sessionStorage (set by the results page or the account page);
 * a direct visit with nothing stored says so plainly.
 */
export default function MistakesPage() {
  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Retry your mistakes</h1>
      </div>
      <MistakesRoom />
    </div>
  );
}
