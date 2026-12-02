/**
 * The return path after a payment: where the student goes back to
 * once the subscription is confirmed. Only a test page is ever a
 * valid return — /mock or /practice, with any query string (the
 * subjects, shuffle and timed choices travel in the address).
 * Anything else is rejected so a crafted link can never bounce the
 * student to another site or an unrelated page.
 */

export function isSafeReturnPath(path: unknown): path is string {
  if (typeof path !== "string" || !path.startsWith("/")) return false;
  if (path.startsWith("//") || path.includes("\\")) return false;
  const [route] = path.split("?");
  return route === "/mock" || route === "/practice";
}
