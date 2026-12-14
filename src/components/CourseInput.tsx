"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { suggestCourses, type CourseEntry } from "@/lib/courses";

/**
 * Aspiring-course field with a suggestions popup: as the student
 * types, matching courses from the list pop up underneath to pick
 * from (tap/click, or arrow keys + Enter; Escape closes). Picking
 * fills the field with the exact listed course name. Picking is
 * never forced — a course outside the list can still be typed in
 * full and saved exactly as typed.
 */
export default function CourseInput({
  courses,
  value,
  onChange,
  placeholder,
}: {
  courses: CourseEntry[];
  value: string;
  onChange: (text: string) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const suggestions = useMemo(() => suggestCourses(courses, value), [courses, value]);
  const showPopup = open && value.trim().length > 0;
  const active = Math.min(highlighted, Math.max(suggestions.length - 1, 0));

  // Keep the keyboard-highlighted suggestion in view while scrolling.
  useEffect(() => {
    if (!showPopup) return;
    listRef.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active, showPopup]);

  function pick(course: string) {
    onChange(course);
    setOpen(false);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!showPopup) {
        setOpen(true);
        return;
      }
      e.preventDefault();
      const delta = e.key === "ArrowDown" ? 1 : -1;
      setHighlighted((prev) => {
        const next = Math.min(Math.max(prev + delta, 0), suggestions.length - 1);
        return next < 0 ? 0 : next;
      });
    } else if (e.key === "Enter" && showPopup && suggestions[active]) {
      e.preventDefault();
      pick(suggestions[active].course);
    } else if (e.key === "Escape" && showPopup) {
      e.preventDefault();
      setOpen(false);
    }
  }

  const query = value.trim().toLowerCase();
  const highlightedName = (name: string) => {
    const at = name.toLowerCase().indexOf(query);
    if (at < 0 || !query) return name;
    return (
      <>
        {name.slice(0, at)}
        <mark className="bg-tg-mist font-extrabold text-tg-blue-deep">
          {name.slice(at, at + query.length)}
        </mark>
        {name.slice(at + query.length)}
      </>
    );
  };

  return (
    <span className="relative block">
      <input
        type="text"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setHighlighted(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={showPopup}
        aria-controls={listId}
        aria-activedescendant={showPopup && suggestions[active] ? `${listId}-${active}` : undefined}
        className="field"
      />
      {showPopup && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label="Course suggestions"
          className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
        >
          {suggestions.length === 0 ? (
            <li className="px-3.5 py-2.5 text-sm text-slate-500">
              No matching course — you can still type it in full.
            </li>
          ) : (
            suggestions.map((entry, i) => (
              <li
                key={entry.course}
                id={`${listId}-${i}`}
                data-index={i}
                role="option"
                aria-selected={i === active}
                // Keep focus in the field so the tap registers as a pick.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(entry.course)}
                onMouseEnter={() => setHighlighted(i)}
                className={`cursor-pointer px-3.5 py-2.5 text-[15px] ${
                  i === active ? "bg-tg-mist text-tg-blue-deep" : "text-slate-800"
                }`}
              >
                {highlightedName(entry.course)}
              </li>
            ))
          )}
        </ul>
      )}
    </span>
  );
}
