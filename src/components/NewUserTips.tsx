"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  PLATFORM_TIPS,
  parsePlatformTipsState,
  platformTipsStorageKey,
  serializePlatformTipsState,
  type PlatformTipsState,
} from "@/lib/platformTips";

/**
 * Guided tips for new students: a short step-by-step card that
 * teaches how the platform works (mock, practice, WAEC,
 * flashcards, offline packs, chatroom/inbox, parent/centre).
 *
 * - Shows once per account on this device, on the home page and
 *   in My Account, until the student finishes or skips it.
 * - Leaving halfway remembers the step, so coming back resumes
 *   where they stopped instead of starting over.
 * - After it is done, the home page shows nothing (no clutter);
 *   My Account keeps a small "Platform tips" card to reopen it.
 */
export default function NewUserTips({
  userId,
  firstName,
  variant,
}: {
  userId: string;
  firstName?: string;
  variant: "home" | "account";
}) {
  const [state, setState] = useState<PlatformTipsState | null>(null);
  const [reopened, setReopened] = useState(false);

  /* eslint-disable react-hooks/set-state-in-effect -- dismissed state lives in localStorage, client-only; reading it after mount avoids a flash for students who already dismissed the tips */
  useEffect(() => {
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(platformTipsStorageKey(userId));
    } catch {
      raw = null;
    }
    setState(parsePlatformTipsState(raw));
  }, [userId]);
  /* eslint-enable react-hooks/set-state-in-effect */

  function save(next: PlatformTipsState) {
    setState(next);
    try {
      window.localStorage.setItem(
        platformTipsStorageKey(userId),
        serializePlatformTipsState(next),
      );
    } catch {
      // Storage blocked (private mode): tips simply show again
      // next visit; nothing breaks.
    }
  }

  // Not read from the device yet — render nothing so the card
  // never flashes for a student who already dismissed it.
  if (state === null) return null;

  const showStepper = !state.done || reopened;

  if (!showStepper) {
    if (variant === "home") return null;
    return (
      <section className="card mt-6" aria-label="Platform tips">
        <p className="eyebrow">Help</p>
        <h2 className="section-title mt-1">How this platform works</h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600">
          A short guide to mock exams, practice, WAEC / GCE, flashcards, offline
          packs, chatroom and more — open it any time you need a reminder.
        </p>
        <button
          type="button"
          className="btn btn-secondary mt-4"
          onClick={() => {
            setReopened(true);
            save({ done: true, step: 0 });
          }}
        >
          View platform tips
        </button>
      </section>
    );
  }

  const stepIndex = Math.min(state.step, PLATFORM_TIPS.length - 1);
  const tip = PLATFORM_TIPS[stepIndex];
  const isLast = stepIndex === PLATFORM_TIPS.length - 1;
  const greeting =
    stepIndex === 0 && firstName ? `Welcome, ${firstName}. ` : "";

  function finish() {
    setReopened(false);
    save({ done: true, step: 0 });
  }

  return (
    <section
      className="card mt-6 border-2 border-tg-blue/30 sm:mt-8"
      aria-label="Platform tips for new students"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow">New here? Start with these tips</p>
          <h2 className="section-title mt-1">{tip.title}</h2>
        </div>
        <button
          type="button"
          onClick={finish}
          className="btn btn-ghost btn-sm shrink-0"
          aria-label="Skip platform tips"
        >
          Skip tips ✕
        </button>
      </div>

      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-700 sm:text-base">
        {greeting}
        {tip.body}
      </p>

      <div
        className="mt-5 h-2 overflow-hidden rounded-full bg-slate-100"
        role="progressbar"
        aria-valuemin={1}
        aria-valuemax={PLATFORM_TIPS.length}
        aria-valuenow={stepIndex + 1}
        aria-label={`Tip ${stepIndex + 1} of ${PLATFORM_TIPS.length}`}
      >
        <div
          className="h-full rounded-full bg-tg-blue transition-all"
          style={{ width: `${((stepIndex + 1) / PLATFORM_TIPS.length) * 100}%` }}
        />
      </div>
      <p className="mt-2 text-xs font-semibold text-slate-500">
        Tip {stepIndex + 1} of {PLATFORM_TIPS.length}
      </p>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <Link href={tip.href} className="btn btn-secondary">
          {tip.linkLabel} →
        </Link>
        <div className="flex gap-3 sm:ml-auto">
          {stepIndex > 0 && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => save({ done: state.done, step: stepIndex - 1 })}
            >
              ← Back
            </button>
          )}
          {isLast ? (
            <button type="button" className="btn btn-primary" onClick={finish}>
              Finish — I understand
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => save({ done: state.done, step: stepIndex + 1 })}
            >
              Next tip →
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
