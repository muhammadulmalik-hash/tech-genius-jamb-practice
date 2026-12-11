/**
 * Exam-active signal: while a student is taking a test, the test page
 * marks the document with a `data-exam-active` attribute holding which
 * kind of test it is ("mock", "practice" or "waec"), and the site header and
 * footer navigation watch it and hide themselves entirely (see
 * SiteHeader, FooterNav and LockedLink) — the links are gone until
 * the test is submitted, so the student cannot tap away from it.
 * The flag is cleared as soon as the test ends — submitted, timed
 * out, or auto-submitted — or when the test page unmounts, so
 * navigation always comes back. Safe to import on the server: every
 * function no-ops when there is no document.
 */

/** Attribute on <html> while a test is in progress; its value is the kind. */
export const EXAM_ACTIVE_ATTRIBUTE = "data-exam-active";

/** Window event fired whenever the flag is set or cleared. */
export const EXAM_ACTIVE_EVENT = "exam-active-change";

/** The kind of test in progress. */
export type ExamKind = "mock" | "practice" | "waec";

export function isExamActive(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.hasAttribute(EXAM_ACTIVE_ATTRIBUTE);
}

/** Which kind of test is in progress, or null when none is. */
export function getExamKind(): ExamKind | null {
  if (typeof document === "undefined") return null;
  const value = document.documentElement.getAttribute(EXAM_ACTIVE_ATTRIBUTE);
  return value === "mock" || value === "practice" || value === "waec" ? value : null;
}

/** Mark a test of `kind` as in progress, or clear the flag with null. */
export function setExamActive(kind: ExamKind | null): void {
  if (typeof document === "undefined") return;
  const el = document.documentElement;
  if (getExamKind() === kind) return;
  if (kind === null) {
    el.removeAttribute(EXAM_ACTIVE_ATTRIBUTE);
  } else {
    el.setAttribute(EXAM_ACTIVE_ATTRIBUTE, kind);
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(EXAM_ACTIVE_EVENT, { detail: { active: kind !== null, kind } }),
    );
  }
}

/** Calls `listener` on every set/clear. Returns an unsubscribe function. */
export function subscribeExamActive(listener: (active: boolean) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<{ active?: unknown }>).detail;
    if (typeof detail?.active === "boolean") listener(detail.active);
  };
  window.addEventListener(EXAM_ACTIVE_EVENT, handler);
  return () => window.removeEventListener(EXAM_ACTIVE_EVENT, handler);
}

/** Calls `listener` with the kind in progress (null when none). Returns an unsubscribe function. */
export function subscribeExamKind(listener: (kind: ExamKind | null) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<{ kind?: unknown }>).detail;
    if (detail?.kind === "mock" || detail?.kind === "practice" || detail?.kind === "waec" || detail?.kind === null) {
      listener(detail.kind);
    }
  };
  window.addEventListener(EXAM_ACTIVE_EVENT, handler);
  return () => window.removeEventListener(EXAM_ACTIVE_EVENT, handler);
}
