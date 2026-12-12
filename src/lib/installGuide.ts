/** Pure helpers for the offline-packs install guide. */

export type InstallPlatform = "ios" | "android" | "other";

export function installPlatform(userAgent: string): InstallPlatform {
  if (/iphone|ipad|ipod/i.test(userAgent)) return "ios";
  if (/android/i.test(userAgent)) return "android";
  return "other";
}

/** Shown when the browser gives no one-click install prompt. */
export function installFallback(platform: InstallPlatform): string {
  if (platform === "ios") {
    return "On iPhone: tap Share in Safari, then “Add to Home Screen”, then Add.";
  }
  if (platform === "android") {
    return "No prompt? Tap Chrome’s ⋮ menu, then “Install app” (or “Add to Home screen”).";
  }
  return "No prompt? Use your browser menu: “Install app” or “Add to Home screen”.";
}

export function isInstalledApp(standaloneDisplay: boolean, navigatorStandalone: boolean): boolean {
  return standaloneDisplay || navigatorStandalone;
}

export const OFFLINE_GUIDE_STEPS = [
  "Install the app — one tap on the button above.",
  "Download a pack below while you have data.",
  "Data off? Open the app from your home screen and practise offline.",
  "Data back? Open the app — your answers sync (or tap Sync now).",
] as const;
