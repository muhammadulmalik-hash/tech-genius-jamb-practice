/**
 * True only when the site runs inside the Capacitor mobile app.
 *
 * The app's WebView exposes `window.Capacitor`; its user agent
 * also carries "Capacitor". Either signal is enough.
 *
 * Electron (the desktop app) is deliberately NOT detected here:
 * a new window there stays inside the app, so opening a link in
 * a new window does not move the flow into the system browser.
 * Desktop behaviour must stay exactly as it is.
 */
export function isCapacitorApp(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as Window & { Capacitor?: unknown };
  if (typeof w.Capacitor !== "undefined") return true;
  return window.navigator.userAgent.includes("Capacitor");
}
