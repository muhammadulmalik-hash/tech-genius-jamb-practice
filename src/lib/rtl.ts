/**
 * Automatic right-to-left layout for Arabic content.
 *
 * Whenever the platform sees Arabic in a question, an option, a test
 * title or a subject, it aligns that piece of content right to left
 * on its own — the teacher does nothing, and English content is
 * untouched. The rule is simple and deliberate: any Arabic-script
 * character makes the whole piece RTL, so a question that is
 * mostly English with one Arabic word also right-aligns.
 */

// Arabic-script Unicode ranges: Arabic, Arabic Supplement,
// Arabic Extended-A, and the Arabic presentation forms.
const ARABIC_RE =
  /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

/** True when the text contains any Arabic-script character. */
export function containsArabic(text: string): boolean {
  return ARABIC_RE.test(text);
}

/**
 * The writing direction for a piece of content: "rtl" whenever it
 * contains Arabic, "ltr" otherwise. Applied as the `dir` attribute
 * wherever questions, options, titles and subjects are rendered.
 */
export function directionFor(text: string): "rtl" | "ltr" {
  return containsArabic(text) ? "rtl" : "ltr";
}
