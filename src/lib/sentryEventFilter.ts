/**
 * Client-side Sentry event filter: drop errors from the Microsoft Clarity
 * analytics tag.
 *
 * Sentry issue TECH-GENIUS-JAMB-PRACTICE-2 is a generic
 * `TypeError: Cannot read properties of undefined (reading 'v')` thrown by
 * Clarity's minified tag script (`https://www.clarity.ms/tag/zois55csav`,
 * loaded in `src/app/layout.tsx`). It fires on some homepage loads, the
 * page still renders fine, and it is not app code — so the events are
 * noise. Sentry records the frame filename in two forms, so both are
 * matched:
 *
 * - `https://www.clarity.ms/tag/zois55csav` — the real script URL.
 * - `app:///tag/zois55csav` — the form Sentry stores for the same frame.
 *
 * The filter matches ONLY on stack-frame filenames, never on the error
 * message: the message is generic and the same text could come from real
 * app code, which must still be reported.
 */
import type { ErrorEvent, StackFrame } from "@sentry/nextjs";

// Substrings that identify a Clarity tag frame, in either recorded form.
const CLARITY_FRAME_MARKERS = ["clarity.ms", "zois55csav"] as const;

function isClarityTagFrame(frame: StackFrame): boolean {
  const filename = frame.filename;
  if (typeof filename !== "string") return false;
  return CLARITY_FRAME_MARKERS.some((marker) => filename.includes(marker));
}

function allFrames(event: ErrorEvent): StackFrame[] {
  const frames: StackFrame[] = [];
  for (const value of event.exception?.values ?? []) {
    frames.push(...(value.stacktrace?.frames ?? []));
  }
  return frames;
}

/**
 * Sentry `beforeSend` hook for the browser client: returns `null` to drop
 * events whose stack frames point at the Clarity tag script, and passes
 * everything else through unchanged.
 */
export function filterClarityTagEvents(event: ErrorEvent): ErrorEvent | null {
  return allFrames(event).some(isClarityTagFrame) ? null : event;
}
