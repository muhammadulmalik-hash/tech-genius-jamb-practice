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
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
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
        </div>
        {counting && c.weeksToUtme > 0 && (
          <p className="shrink-0 rounded-xl bg-tg-mist px-3 py-2 text-sm font-bold text-tg-blue-deep">
            {c.weeksToUtme} {c.weeksToUtme === 1 ? "week" : "weeks"} left
          </p>
        )}
      </div>
      <div className="mt-4 grid w-full grid-cols-2 gap-2.5 sm:gap-3">
            <div className="min-w-0 w-full rounded-2xl border border-tg-blue/15 bg-gradient-to-br from-tg-mist to-white p-3 sm:p-4 shadow-sm">
              <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-tg-blue">
                Exam window
              </p>
              <p className="mt-1.5 text-base font-extrabold leading-snug tracking-tight text-tg-blue-deep sm:text-xl">
                {UTME_WINDOW_LABEL}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 sm:text-sm">
                Counting to the first day,{" "}
                <span className="font-bold text-slate-800">{UTME_START_LABEL}</span>
              </p>
              {counting && (
                <p className="mt-2.5 inline-flex whitespace-nowrap rounded-full sm:mt-3 bg-tg-blue px-3 py-1 text-xs font-extrabold text-white">
                  {c.daysToUtme} {c.daysToUtme === 1 ? "day" : "days"} away
                </p>
              )}
            </div>

            <div className="min-w-0 w-full rounded-2xl border border-tg-orange/20 bg-gradient-to-br from-orange-50 to-white p-3 sm:p-4 shadow-sm">
              <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-tg-orange">
                JAMB mock
              </p>
              <p className="mt-1.5 text-base font-extrabold leading-snug tracking-tight text-tg-blue-deep sm:text-xl">
                {JAMB_MOCK_LABEL}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 sm:text-sm">
                {c.phase === "before-mock"
                  ? "Your full rehearsal before the main exam."
                  : "The mock date has passed — focus on the main exam."}
              </p>
              {c.phase === "before-mock" ? (
                <p className="mt-2.5 inline-flex whitespace-nowrap rounded-full sm:mt-3 bg-tg-orange px-3 py-1 text-xs font-extrabold text-white">
                  {c.daysToMock} {c.daysToMock === 1 ? "day" : "days"} away
                </p>
              ) : (
                <p className="mt-2.5 inline-flex whitespace-nowrap rounded-full sm:mt-3 bg-slate-100 px-3 py-1 text-xs font-extrabold text-slate-600">
                  Done
                </p>
              )}
        </div>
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
