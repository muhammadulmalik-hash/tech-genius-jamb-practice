/**
 * "Explain this question" — grounded, cached, NO live AI
 * (Phase 3, strategy 2.12, with the owner's no-paid-AI rule).
 *
 * What this is: a templated re-presentation of ONLY the
 * verified answer + the bank's existing explanation. It
 * cannot contradict the key because the key is its input,
 * and it invents no reasoning: when a question has no
 * explanation yet, it says so plainly instead of making one
 * up. The "simpler example" is a placeholder slot filled
 * from the explanation's own first step — labelled as such,
 * never fabricated content.
 *
 * Results are cached per question+style (ExplanationCache),
 * keyed also by a hash of the source answer+explanation, so
 * a corrected bank question rebuilds its explanation instead
 * of serving a stale one.
 *
 * A future paid provider plugs in behind ExplanationProvider
 * + the EXPLAIN_AI_PROVIDER_ENABLED env flag (default OFF).
 * There is deliberately NO network code here: enabling the
 * flag today changes nothing until a provider is implemented
 * and a budget approved.
 */

import type { PracticeQuestion } from "./jamb";

export const EXPLANATION_MONTHLY_LIMIT = 200;
export type ExplanationStyle = "standard" | "simple";

export interface GroundedExplanation {
  /** The verified correct option, letter + text. */
  correctOption: string;
  headline: string;
  /** The bank explanation, sentence-stepped. Empty when none. */
  steps: string[];
  /** Simpler-example slot, derived from the explanation only. */
  simplerExample: string;
  source: "verified-explanation" | "answer-only";
  /** Honest labelling: templated from verified content, not AI. */
  label: string;
}

const LETTERS = ["A", "B", "C", "D"];

function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function buildGroundedExplanation(
  question: Pick<PracticeQuestion, "options" | "answer" | "explanation" | "topic">,
  style: ExplanationStyle = "standard",
): GroundedExplanation {
  const correctText = question.options[question.answer] ?? "";
  const correctOption = `${LETTERS[question.answer] ?? "?"} — ${correctText}`;
  const explanation = question.explanation?.trim() ?? "";
  const label = "Built from the verified answer and explanation for this question.";
  if (!explanation) {
    return {
      correctOption,
      headline: `The correct answer is ${correctOption}.`,
      steps: [],
      simplerExample:
        "No worked explanation is saved for this question yet, so there is no simpler example to show — we would rather say that than invent one. The verified answer above is the one to learn.",
      source: "answer-only",
      label,
    };
  }
  const sentences = splitSentences(explanation);
  const steps = style === "simple" ? sentences.slice(0, 3) : sentences;
  return {
    correctOption,
    headline:
      style === "simple"
        ? `In short: the answer is ${correctOption}.`
        : `The correct answer is ${correctOption}. Here is why, step by step:`,
    steps,
    simplerExample: `Think of it this way — start from this: ${sentences[0]}`,
    source: "verified-explanation",
    label,
  };
}

/** Fingerprint of the source a cached explanation was built from. */
export function explanationSourceFingerprint(
  question: Pick<PracticeQuestion, "options" | "answer" | "explanation">,
): string {
  // Small stable hash (FNV-1a) — cache invalidation only,
  // not a security boundary; the server module may swap in
  // SHA-256, the contract is "changes iff source changes".
  const text = `${question.answer}|${question.options.join("|")}|${question.explanation ?? ""}`;
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Fair-use month key in WAT (YYYY-MM). */
export function explanationMonthKey(now = new Date()): string {
  const wat = new Date(now.getTime() + 60 * 60 * 1000);
  return wat.toISOString().slice(0, 7);
}

export interface FairUse {
  used: number;
  limit: number;
  remaining: number;
}

export function fairUse(used: number): FairUse {
  return {
    used,
    limit: EXPLANATION_MONTHLY_LIMIT,
    remaining: Math.max(0, EXPLANATION_MONTHLY_LIMIT - used),
  };
}

/**
 * Future provider seam. A provider may ONLY rephrase the
 * grounded input it is handed (verified answer + existing
 * explanation) — the interface takes no free-form prompt,
 * so a future implementation cannot drift off-key by design.
 */
export interface ExplanationProvider {
  name: string;
  rephrase(input: {
    correctOption: string;
    explanation: string;
    style: ExplanationStyle;
  }): Promise<string[]>;
}

/**
 * The provider, if any. Default OFF; even with the flag on,
 * no provider is implemented and no network call exists —
 * this returns null until a budget is approved and a
 * provider is deliberately added.
 */
export function getExplanationProvider(
  env: Record<string, string | undefined> = process.env,
): ExplanationProvider | null {
  if (env.EXPLAIN_AI_PROVIDER_ENABLED !== "true") return null;
  return null; // Flag recognised; no provider implemented (no spend).
}
