"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { LOGO_URL } from "@/lib/seo";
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
 *
 * Presentation: a premium brand-gradient header carrying the
 * actual Tech Genius logo (the same logo file the site header
 * uses via LOGO_URL, so the tips always match the site
 * header branding), one clean line icon per tip in a soft medallion,
 * segmented progress, and
 * buttons that always wrap inside the card on small phones —
 * nothing is ever cut off at the right edge.
 */

/** One simple line icon per tip, drawn inline (no emoji, no
 * external assets). Keyed by tip id; unknown ids fall back to
 * the welcome compass. */
function TipIcon({ id }: { id: string }) {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    viewBox: "0 0 24 24",
    "aria-hidden": true,
    className: "h-7 w-7",
  };
  switch (id) {
    case "mock":
      // Stopwatch — timed full exam.
      return (
        <svg {...common}>
          <circle cx="12" cy="13" r="7.5" />
          <path d="M12 9.5V13l2.5 1.5M9.5 2.5h5M12 2.5V5" />
        </svg>
      );
    case "practice":
      // Target — focus on one subject/topic.
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <circle cx="12" cy="12" r="4.5" />
          <circle cx="12" cy="12" r="0.5" fill="currentColor" />
        </svg>
      );
    case "waec":
      // Document — past paper.
      return (
        <svg {...common}>
          <path d="M7 3h7l4 4v14H7z" />
          <path d="M14 3v4h4M10 12h5M10 16h5" />
        </svg>
      );
    case "flashcards":
      // Stacked cards.
      return (
        <svg {...common}>
          <rect x="4" y="7" width="13" height="13" rx="2" />
          <path d="M8 7V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2" />
        </svg>
      );
    case "offline":
      // Download into a tray — pack saved on the phone.
      return (
        <svg {...common}>
          <path d="M12 4v10M7.5 10 12 14.5 16.5 10" />
          <path d="M4 17v1.5A1.5 1.5 0 0 0 5.5 20h13A1.5 1.5 0 0 0 20 18.5V17" />
        </svg>
      );
    case "chatroom":
      // Speech bubbles — students together.
      return (
        <svg {...common}>
          <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H12l-4.5 4v-4h-1A2.5 2.5 0 0 1 4 13.5z" />
          <path d="M8 8.5h8M8 12h5" />
        </svg>
      );
    case "parent-centre":
      // People — parent, centre, account.
      return (
        <svg {...common}>
          <circle cx="9" cy="8" r="3.2" />
          <path d="M3.5 19.5c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5" />
          <path d="M15.5 5.4a3.2 3.2 0 0 1 0 5.9M17.8 15.3c1.5.7 2.5 2.1 2.9 4.2" />
        </svg>
      );
    default:
      // Compass — welcome / find your course.
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="m15.5 8.5-1.8 5.2-5.2 1.8 1.8-5.2z" />
        </svg>
      );
  }
}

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
      <section
        className="mt-6 overflow-hidden rounded-[1.75rem] border border-blue-100 bg-white shadow-[var(--shadow-card)]"
        aria-label="Platform tips"
      >
        <div className="flex flex-wrap items-center gap-4 px-5 py-5 sm:px-7">
          <Image
            src={LOGO_URL}
            alt="Tech Genius logo"
            width={56}
            height={56}
            className="h-14 w-14 shrink-0 rounded-2xl bg-white object-contain shadow-sm ring-1 ring-blue-100"
          />
          <div className="min-w-0 flex-1 basis-56">
            <p className="eyebrow">Help</p>
            <h2 className="mt-1 text-lg font-black tracking-[-0.02em] text-tg-ink">
              How this platform works
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              A short guide to mock exams, practice, WAEC / GCE, flashcards,
              offline packs, chatroom and more — open it any time you need a
              reminder.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary w-full shrink-0 whitespace-normal text-center min-[480px]:w-auto"
            onClick={() => {
              setReopened(true);
              save({ done: true, step: 0 });
            }}
          >
            View platform tips
          </button>
        </div>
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
      className="mt-6 overflow-hidden rounded-[1.75rem] border border-blue-100 bg-white shadow-[0_20px_45px_rgb(8_78_126/0.14)] sm:mt-8"
      aria-label="Platform tips for new students"
    >
      {/* Brand header band */}
      <div className="relative overflow-hidden bg-gradient-to-r from-tg-blue-dark via-tg-blue-deep to-tg-blue px-5 py-4 sm:px-7">
        <span
          aria-hidden
          className="pointer-events-none absolute -right-10 -top-14 h-36 w-36 rounded-full bg-white/10"
        />
        <span
          aria-hidden
          className="pointer-events-none absolute -bottom-16 right-24 h-28 w-28 rounded-full bg-white/[0.07]"
        />
        <div className="relative flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Image
              src={LOGO_URL}
              alt="Tech Genius logo"
              width={48}
              height={48}
              className="h-11 w-11 shrink-0 rounded-xl bg-white object-contain shadow-sm ring-1 ring-white/60 sm:h-12 sm:w-12"
            />
            <div className="min-w-0">
              <p className="text-[0.68rem] font-black uppercase tracking-[0.17em] text-white/75">
                New here? Start with these tips
              </p>
              <p className="truncate text-sm font-extrabold text-white">
                Tech Genius guide
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={finish}
            className="shrink-0 whitespace-normal rounded-full bg-white/10 px-3.5 py-2 text-sm font-bold text-white shadow-[inset_0_0_0_1px_rgb(255_255_255/0.35)] transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white active:scale-[0.98]"
            aria-label="Skip platform tips"
          >
            Skip tips ✕
          </button>
        </div>
      </div>

      {/* Tip body */}
      <div className="px-5 py-6 sm:px-7 sm:py-7">
        <div key={tip.id} className="flex items-start gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-tg-mist to-white text-tg-blue-deep shadow-[inset_0_0_0_1px_#b9dcf8,0_8px_18px_rgb(18_135_228/0.12)]">
            <TipIcon id={tip.id} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-[1.3rem] font-black leading-snug tracking-[-0.025em] text-tg-ink sm:text-2xl">
              {tip.title}
            </h2>
            <p className="mt-2 max-w-2xl break-words text-[0.95rem] leading-7 text-slate-600 sm:text-base">
              {greeting}
              {tip.body}
            </p>
          </div>
        </div>

        {/* Segmented progress — one segment per tip */}
        <div className="mt-6 flex items-center gap-3">
          <div
            className="flex flex-1 gap-1.5"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={PLATFORM_TIPS.length}
            aria-valuenow={stepIndex + 1}
            aria-label={`Tip ${stepIndex + 1} of ${PLATFORM_TIPS.length}`}
          >
            {PLATFORM_TIPS.map((t, i) => (
              <span
                key={t.id}
                data-tip-segment={i <= stepIndex ? "filled" : "empty"}
                className={`h-1.5 flex-1 rounded-full transition-colors ${
                  i <= stepIndex
                    ? "bg-gradient-to-r from-tg-blue to-tg-blue-deep"
                    : "bg-slate-200"
                }`}
              />
            ))}
          </div>
          <p className="shrink-0 text-xs font-extrabold uppercase tracking-wide text-slate-500">
            Tip {stepIndex + 1} of {PLATFORM_TIPS.length}
          </p>
        </div>

        {/* Actions — always inside the card, wrapping on phones */}
        <div className="mt-5 grid grid-cols-1 gap-3 min-[520px]:grid-cols-[minmax(0,1fr)_auto] min-[520px]:items-center">
          <Link
            href={tip.href}
            className="btn btn-secondary w-full whitespace-normal text-center min-[520px]:w-auto min-[520px]:justify-self-start"
          >
            {tip.linkLabel} →
          </Link>
          <div className="flex gap-2.5">
            {stepIndex > 0 && (
              <button
                type="button"
                className="btn btn-ghost shrink-0 whitespace-normal"
                onClick={() => save({ done: state.done, step: stepIndex - 1 })}
              >
                ← Back
              </button>
            )}
            {isLast ? (
              <button
                type="button"
                className="btn btn-primary min-w-0 flex-1 whitespace-normal text-center min-[520px]:flex-none"
                onClick={finish}
              >
                Finish — I understand
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary min-w-0 flex-1 whitespace-normal text-center min-[520px]:flex-none"
                onClick={() => save({ done: state.done, step: stepIndex + 1 })}
              >
                Next tip →
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
