"use client";

import { useEffect, useRef } from "react";
import {
  isStandaloneDisplay,
  LEGACY_NOTIFICATION_PROMPT_ATTEMPT_KEYS,
  NOTIFICATION_PROMPT_GESTURE_EVENTS,
  promptRequestCooledDown,
  shouldRequestNotificationPermission,
  shouldSubscribeSilently,
} from "@/lib/push";

/**
 * Notifications opt-in, owner's design: NO notifications button
 * anywhere and NO custom popup. Only the phone's own native
 * permission prompt, in the installed app, signed in. Allow
 * enables BOTH JAMB study reminders and chatroom message push
 * (one subscription); deny means no notifications at all. The
 * plain website in a normal browser never prompts. Turning off
 * later is via the phone's app notification settings only.
 *
 * Robustness (the prompt still did not appear for the owner
 * after the first fix, so every one-shot assumption is gone):
 * - Gesture handlers are armed immediately on mount, in the
 *   capture phase, before sign-in state is known — a tap can
 *   never be missed because evaluation had not run yet, or
 *   because the tapped element stopped propagation.
 * - Installed-app detection and permission are re-read fresh
 *   on EVERY tap, not captured once at mount: display mode can
 *   settle after first paint, and a home-screen launch can
 *   start in a browser surface before switching.
 * - No stored attempt flag gates anything (v1/v2 keys are
 *   cleared): while permission is "default", every tap
 *   requests the native prompt until the student decides.
 *   Chrome itself suppresses the prompt after a deny, and a
 *   short cooldown folds touchend+click into one request.
 * - Signed-in state is tracked continuously: the server prop,
 *   plus a session recheck in the installed app until signed
 *   in (signing in inside the app may not reload the layout).
 * - requestPermission() is invoked synchronously inside the
 *   gesture handler — no await before it — so Chrome's
 *   transient activation is intact.
 * - Permission changes made in Chrome/Android settings are
 *   picked up via the Permissions API and on focus/pageshow,
 *   so resetting a denied permission re-arms the next tap and
 *   a grant subscribes silently.
 */
export default function NotificationPrompt({ signedIn }: { signedIn: boolean }) {
  const signedInRef = useRef(signedIn);
  signedInRef.current = signedIn;

  useEffect(() => {
    let cancelled = false;
    let requesting = false;
    let lastRequestAt: number | null = null;
    let sessionTimer: ReturnType<typeof setInterval> | null = null;
    let permissionStatus: PermissionStatus | null = null;

    const supported =
      "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    if (!supported) return;

    for (const key of LEGACY_NOTIFICATION_PROMPT_ATTEMPT_KEYS) {
      try { localStorage.removeItem(key); } catch { /* ignore */ }
    }

    function standaloneNow(): boolean {
      return isStandaloneDisplay({
        displayModeStandalone: window.matchMedia("(display-mode: standalone)").matches,
        displayModeMinimalUi: window.matchMedia("(display-mode: minimal-ui)").matches,
        displayModeFullscreen: window.matchMedia("(display-mode: fullscreen)").matches,
        navigatorStandalone: (navigator as { standalone?: boolean }).standalone,
        androidAppReferrer: document.referrer.startsWith("android-app://"),
      });
    }

    async function subscribeDevice() {
      try {
        const reg = await navigator.serviceWorker.ready;
        const existing = await reg.pushManager.getSubscription().catch(() => null);
        if (existing) {
          await fetch("/api/push/subscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(existing.toJSON()),
          }).catch(() => {});
          return;
        }
        const { publicKey } = await (await fetch("/api/push/subscribe")).json();
        if (!publicKey) return;
        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
        });
        await fetch("/api/push/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(sub.toJSON()),
        });
      } catch { /* best-effort; next installed-app open retries silently */ }
    }

    function evaluateSilentSubscribe() {
      if (cancelled) return;
      if (shouldSubscribeSilently({
        standalone: standaloneNow(),
        signedIn: signedInRef.current,
        supported,
        permission: Notification.permission,
      })) {
        void subscribeDevice();
      }
    }

    function onGesture() {
      if (cancelled || requesting) return;
      if (!promptRequestCooledDown(lastRequestAt, Date.now())) return;
      if (!shouldRequestNotificationPermission({
        standalone: standaloneNow(),
        signedIn: signedInRef.current,
        supported,
        permission: Notification.permission,
      })) return;
      requesting = true;
      lastRequestAt = Date.now();
      // Synchronous invocation inside the gesture: transient
      // activation must still be live when Chrome sees this.
      let result: Promise<NotificationPermission> | undefined;
      try {
        result = Notification.requestPermission();
      } catch {
        requesting = false;
        return;
      }
      Promise.resolve(result)
        .catch(() => Notification.permission)
        .then(async (permission) => {
          requesting = false;
          if (!cancelled && permission === "granted") await subscribeDevice();
          // "default" (dismissed / quiet UI / never presented):
          // nothing recorded — the next tap requests again.
          // "denied": Chrome blocks the prompt until the student
          // resets notifications in Chrome/Android settings;
          // the permission-change listener below re-arms us.
        });
    }

    for (const event of NOTIFICATION_PROMPT_GESTURE_EVENTS) {
      window.addEventListener(event, onGesture, { capture: true, passive: true });
    }

    const onVisible = () => {
      if (document.visibilityState === "visible") evaluateSilentSubscribe();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", evaluateSilentSubscribe);
    window.addEventListener("focus", evaluateSilentSubscribe);

    // Permission flipped in settings while the app was open.
    try {
      navigator.permissions
        ?.query({ name: "notifications" as PermissionName })
        .then((status) => {
          if (cancelled) return;
          permissionStatus = status;
          status.onchange = evaluateSilentSubscribe;
        })
        .catch(() => {});
    } catch { /* Permissions API unavailable; focus checks cover it */ }

    evaluateSilentSubscribe();

    if (!signedInRef.current) {
      // Installed app may open signed out and sign in without a
      // full reload, so the layout prop stays false. Recheck
      // the session (installed app only) until signed in; the
      // gesture handlers above are already armed meanwhile.
      const checkSession = async () => {
        if (cancelled || signedInRef.current) {
          if (sessionTimer) clearInterval(sessionTimer);
          sessionTimer = null;
          return;
        }
        if (!standaloneNow()) return;
        try {
          const res = await fetch("/api/chat/unread", { cache: "no-store" });
          if (res.ok && !cancelled) {
            signedInRef.current = true;
            if (sessionTimer) clearInterval(sessionTimer);
            sessionTimer = null;
            evaluateSilentSubscribe();
          }
        } catch { /* offline; next tick retries */ }
      };
      void checkSession();
      sessionTimer = setInterval(() => { void checkSession(); }, 5000);
    }

    return () => {
      cancelled = true;
      for (const event of NOTIFICATION_PROMPT_GESTURE_EVENTS) {
        window.removeEventListener(event, onGesture, { capture: true });
      }
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", evaluateSilentSubscribe);
      window.removeEventListener("focus", evaluateSilentSubscribe);
      if (permissionStatus) permissionStatus.onchange = null;
      if (sessionTimer) clearInterval(sessionTimer);
    };
  }, []);

  return null;
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}
