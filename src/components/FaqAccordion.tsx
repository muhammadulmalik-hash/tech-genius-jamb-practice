"use client";

import { useState } from "react";
import { FAQ_ITEMS } from "@/lib/seo";

/**
 * The homepage FAQ as a dropdown accordion — the same questions and
 * answers as FAQ_ITEMS, word for word, just like the Tech Genius CBT
 * site. One item is open at a time; the first is open on load, so
 * an answer is visible without a click, as before.
 */
export default function FaqAccordion() {
  const [open, setOpen] = useState<number | null>(0);

  return (
    <div className="card-flush divide-y divide-slate-100">
      {FAQ_ITEMS.map((item, i) => {
        const isOpen = open === i;
        return (
          <div key={item.question}>
            <button
              type="button"
              onClick={() => setOpen(isOpen ? null : i)}
              aria-expanded={isOpen}
              className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-slate-50/80 sm:px-6"
            >
              <span className="text-[15px] font-bold text-tg-blue-deep">{item.question}</span>
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                className={`h-5 w-5 shrink-0 text-tg-blue transition-transform duration-200 ${
                  isOpen ? "rotate-180" : ""
                }`}
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            {isOpen && (
              <p className="px-5 pb-5 text-sm leading-relaxed text-slate-600 sm:px-6">{item.answer}</p>
            )}
          </div>
        );
      })}
    </div>
  );
}
