"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { isCapacitorApp } from "@/lib/isNativeApp";
import {
  GOOGLE_APP_FLOW_STORAGE_KEY,
  GOOGLE_APP_SCHEME,
  deriveCodeChallenge,
  navigateToAppFinish,
  newAppState,
  newCodeVerifier,
  supportsAppPkce,
} from "@/lib/googleAppPkce";

/**
 * "Continue with Google" — three behaviours, one button:
 *
 * - Normal browser: a plain link to the Google sign-in start
 *   route, carrying the return path, exactly as before.
 * - Capacitor app WITHOUT the native plugins (or without Web
 *   Crypto): the PR #4 fallback — the link opens in the system
 *   browser (target="_blank") and the student lands signed in
 *   there, as before.
 * - Capacitor app WITH the Browser + App plugins (the mobile
 *   slice installs @capacitor/browser and @capacitor/app): the
 *   native PKCE flow. The button generates a state + code
 *   verifier, derives the S256 challenge, keeps the pair in
 *   sessionStorage, POSTs the state + challenge to app-start,
 *   and opens Google's URL in the system browser (Custom Tab).
 *   The WebView stays on the sign-in page while the browser is
 *   open, so the deep-link listener registered on mount is
 *   still alive when Google sends the app back: it checks the
 *   returned state against the stored one, exchanges the code
 *   with the verifier at app-exchange, and navigates the
 *   WebView to app-finish with the one-time handoff token —
 *   the student ends up signed in INSIDE the app.
 *
 * Failures use the sign-in page's existing error display
 * (google-failed / google-state / google-cancelled): the button
 * never crashes and never hangs silently.
 * The Google "G" is inline SVG, never a hotlinked image.
 * Desktop (Electron) is deliberately untouched: a new window
 * there stays inside the app, so _blank would not fix it.
 */

type CapacitorBrowserPlugin = {
  open: (options: { url: string }) => Promise<void>;
};

type CapacitorAppPlugin = {
  addListener: (
    eventName: "appUrlOpen",
    listener: (data: { url: string }) => void,
  ) => Promise<{ remove: () => Promise<void> }>;
};

type CapacitorPlugins = {
  Browser?: CapacitorBrowserPlugin;
  App?: CapacitorAppPlugin;
};

function capacitorPlugins(): CapacitorPlugins | null {
  if (typeof window === "undefined") return null;
  const w = window as Window & { Capacitor?: { Plugins?: CapacitorPlugins } };
  return w.Capacitor?.Plugins ?? null;
}

/** True only when both native plugins the flow needs are there. */
function hasNativeGooglePlugins(): boolean {
  const plugins = capacitorPlugins();
  return Boolean(plugins?.Browser && plugins?.App);
}

/** True only when the native PKCE flow can run in this WebView. */
function canRunNativeFlow(): boolean {
  return isCapacitorApp() && hasNativeGooglePlugins() && supportsAppPkce();
}

type StoredAppFlow = { state: string; codeVerifier: string };

function readStoredFlow(): StoredAppFlow | null {
  try {
    const raw = sessionStorage.getItem(GOOGLE_APP_FLOW_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof (parsed as StoredAppFlow).state !== "string" ||
      typeof (parsed as StoredAppFlow).codeVerifier !== "string"
    ) {
      return null;
    }
    return parsed as StoredAppFlow;
  } catch {
    return null;
  }
}

function GoogleG() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

export default function GoogleSignInButton() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const next = searchParams.get("next");
  const href = next ? `/api/auth/google?next=${encodeURIComponent(next)}` : "/api/auth/google";
  const [busy, setBusy] = useState(false);
  // Whether the site runs inside the Capacitor app, read as an
  // external value: the server snapshot is "not in the app", so
  // the first paint matches the server's HTML, and the client
  // snapshot then switches the link into the system browser.
  // The app never changes while the page is open, so there is
  // nothing to subscribe to.
  const inApp = useSyncExternalStore(
    () => () => {},
    isCapacitorApp,
    () => false,
  );
  // Same pattern for the native flow: false on the server, then
  // the client snapshot decides once the plugins are visible.
  const nativeFlow = useSyncExternalStore(
    () => () => {},
    canRunNativeFlow,
    () => false,
  );

  // Send the student to the sign-in page's existing error
  // display (SignInForm reads ?error=).
  const showGoogleError = useCallback(
    (error: string) => {
      router.push(`${pathname}?error=${error}`);
    },
    [router, pathname],
  );

  // Handle the deep link from Google's callback: verify the
  // state against the stored flow, then trade the code for a
  // handoff token and finish inside the WebView. Anything that
  // is not our link, has no stored flow, or fails the state
  // check is ignored — never a crash, never a wrong sign-in.
  const handleAppUrlOpen = useCallback(
    (data: { url: string }) => {
      let link: URL;
      try {
        link = new URL(data.url);
      } catch {
        return;
      }
      if (
        link.protocol !== `${GOOGLE_APP_SCHEME}:` ||
        link.hostname !== "auth" ||
        link.pathname !== "/google"
      ) {
        return;
      }
      const stored = readStoredFlow();
      if (!stored) return;
      const error = link.searchParams.get("error");
      if (error) {
        sessionStorage.removeItem(GOOGLE_APP_FLOW_STORAGE_KEY);
        showGoogleError(error === "access_denied" ? "google-cancelled" : "google-failed");
        return;
      }
      const state = link.searchParams.get("state") ?? "";
      if (!state || state !== stored.state) return;
      const code = link.searchParams.get("code") ?? "";
      if (!code) {
        sessionStorage.removeItem(GOOGLE_APP_FLOW_STORAGE_KEY);
        showGoogleError("google-failed");
        return;
      }
      void (async () => {
        try {
          const res = await fetch("/api/auth/google/app-exchange", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              code,
              state,
              codeVerifier: stored.codeVerifier,
            }),
          });
          if (!res.ok) throw new Error("app-exchange failed");
          const exchanged: unknown = await res.json().catch(() => null);
          const handoffToken =
            typeof exchanged === "object" &&
            exchanged !== null &&
            typeof (exchanged as { handoffToken?: unknown }).handoffToken === "string"
              ? (exchanged as { handoffToken: string }).handoffToken
              : "";
          if (!handoffToken) throw new Error("no handoff token");
          sessionStorage.removeItem(GOOGLE_APP_FLOW_STORAGE_KEY);
          navigateToAppFinish(handoffToken);
        } catch {
          sessionStorage.removeItem(GOOGLE_APP_FLOW_STORAGE_KEY);
          showGoogleError("google-failed");
        }
      })();
    },
    [showGoogleError],
  );

  // Register the deep-link listener while the button is mounted
  // — the WebView stays on the sign-in page while the system
  // browser is open, so the listener is still alive on return.
  useEffect(() => {
    if (!nativeFlow) return;
    const plugins = capacitorPlugins();
    if (!plugins?.App) return;
    let handle: { remove: () => Promise<void> } | undefined;
    let cancelled = false;
    void plugins.App.addListener("appUrlOpen", handleAppUrlOpen).then((h) => {
      if (!cancelled) handle = h;
    });
    return () => {
      cancelled = true;
      void handle?.remove();
    };
  }, [nativeFlow, handleAppUrlOpen]);

  async function startNativeFlow() {
    if (busy) return;
    setBusy(true);
    try {
      const state = newAppState();
      const codeVerifier = newCodeVerifier();
      const codeChallenge = await deriveCodeChallenge(codeVerifier);
      sessionStorage.setItem(
        GOOGLE_APP_FLOW_STORAGE_KEY,
        JSON.stringify({ state, codeVerifier }),
      );
      const res = await fetch("/api/auth/google/app-start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          state,
          codeChallenge,
          ...(next ? { next } : {}),
        }),
      });
      if (!res.ok) throw new Error("app-start failed");
      const started: unknown = await res.json().catch(() => null);
      const authUrl =
        typeof started === "object" &&
        started !== null &&
        typeof (started as { authUrl?: unknown }).authUrl === "string"
          ? (started as { authUrl: string }).authUrl
          : "";
      if (!authUrl) throw new Error("no auth URL");
      await capacitorPlugins()?.Browser?.open({ url: authUrl });
    } catch {
      sessionStorage.removeItem(GOOGLE_APP_FLOW_STORAGE_KEY);
      showGoogleError("google-failed");
    } finally {
      setBusy(false);
    }
  }

  if (nativeFlow) {
    return (
      <>
        <button
          type="button"
          onClick={() => void startNativeFlow()}
          disabled={busy}
          className="btn btn-secondary btn-block mt-6"
        >
          <GoogleG />
          {busy ? "Opening Google…" : "Continue with Google"}
        </button>
        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          Opens in your browser to finish signing in.
        </p>
      </>
    );
  }

  return (
    <>
      <a
        href={href}
        target={inApp ? "_blank" : undefined}
        rel={inApp ? "noopener noreferrer" : undefined}
        className="btn btn-secondary btn-block mt-6"
      >
        <GoogleG />
        Continue with Google
      </a>
      {inApp && (
        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          Opens in your browser to finish signing in.
        </p>
      )}
    </>
  );
}
