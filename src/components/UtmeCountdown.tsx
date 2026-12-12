"use client";

import { useState } from "react";
import Link from "next/link";
import {
  getCountdown,
  whatsappShareUrl,
  JAMB_MOCK_LABEL,
  UTME_START_LABEL,
  UTME_WINDOW_LABEL,
} from "@/lib/countdown";

/**
 * UTME countdown + plan strip for the signed-in account page
 * (Phase 1, strategy §2.8 lite: countdown wired to an honest pace
 * message — no mastery/coverage claims, no invented WAEC date).
 *
 * `nowIso` is passed from the server page so the rendered day count
 * is fixed at request time (no hydration flip near midnight).
 */
export default function UtmeCountdown({ nowIso }: { nowIso?: string }) {
  const c = getCountdown(nowIso ? new Date(nowIso) : new Date());
  const [copied, setCopied] = useState(false);

  async function copyShareText() {
    try {
      await navigator.clipboard.writeText(c.shareText);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const counting = c.phase === "before-mock" || c.phase === "mock-to-utme";

  return (
    <section aria-label="UTME countdown" className="card mt-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-tg-blue">
            UTME 2027 countdown
          </p>
          <p className="mt-1 text-3xl font-extrabold tracking-tight text-tg-blue-deep">
            {counting ? (
              <>
                {c.daysToUtme}{" "}
                <span className="text-lg font-bold">
                  {c.daysToUtme === 1 ? "day" : "days"} to UTME
                </span>
              </>
            ) : (
              c.headline
            )}
          </p>
          <p className="mt-1 text-sm text-slate-600">
            Exam window {UTME_WINDOW_LABEL} — counting to the first day, {UTME_START_LABEL}.
            {c.phase === "before-mock" && (
              <>
                {" "}
                JAMB mock: {JAMB_MOCK_LABEL} ({c.daysToMock}{" "}
                {c.daysToMock === 1 ? "day" : "days"} away).
              </>
            )}
            {c.phase === "mock-to-utme" && <> The JAMB mock ({JAMB_MOCK_LABEL}) is done.</>}
          </p>
        </div>
        {counting && c.weeksToUtme > 0 && (
          <p className="rounded-xl bg-tg-mist px-3 py-2 text-sm font-bold text-tg-blue-deep">
            {c.weeksToUtme} {c.weeksToUtme === 1 ? "week" : "weeks"} left
          </p>
        )}
      </div>

      <p className="mt-3 text-sm leading-relaxed text-slate-700">{c.planMessage}</p>

      <div className="mt-4 flex flex-wrap gap-3">
        {counting && (
          <Link href="/mock" className="btn btn-primary">
            Take a mock exam
          </Link>
        )}
        <a
          href={whatsappShareUrl(c.shareText)}
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-secondary"
        >
          Share on WhatsApp
        </a>
        <button type="button" onClick={copyShareText} className="btn btn-secondary">
          {copied ? "Copied — paste to your status" : "Copy for WhatsApp status"}
        </button>
      </div>
    </section>
  );
}
