"use client";

import { useEffect } from "react";
import {
  isStandaloneDisplay,
  LEGACY_NOTIFICATION_PROMPT_ATTEMPT_KEY,
  NOTIFICATION_PROMPT_ATTEMPT_KEY,
  NOTIFICATION_PROMPT_GESTURE_EVENTS,
  promptAttemptRecorded,
  shouldRecordPromptAttempt,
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
 * Why the prompt waits for the first tap: Chrome silently
 * ignores Notification.requestPermission() made without a user
 * gesture (page load, and pointerdown before transient
 * activation), so the old on-load + pointerdown requests could
 * resolve undecided without ever presenting a prompt — and the
 * old attempt flag then blocked every later try. Now the
 * request is made inside a real activation gesture (click /
 * touchend / keydown), and no attempt is recorded unless
 * permission is actually granted, so an undecided result keeps
 * the fallback armed for the next open. The legacy attempt
 * flag is cleared so phones already stuck prompt again.
 */
export default function NotificationPrompt({ signedIn }: { signedIn: boolean }) {
  useEffect(() => {
    let cancelled = false;
    let gestureCleanup: (() => void) | null = null;
    let sessionTimer: ReturnType<typeof setInterval> | null = null;
    let requesting = false;
    let armed = false;

    const supported =
      "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    const standalone = isStandaloneDisplay({
      displayModeStandalone: window.matchMedia("(display-mode: standalone)").matches,
      displayModeMinimalUi: window.matchMedia("(display-mode: minimal-ui)").matches,
      displayModeFullscreen: window.matchMedia("(display-mode: fullscreen)").matches,
      navigatorStandalone: (navigator as { standalone?: boolean }).standalone,
      androidAppReferrer: document.referrer.startsWith("android-app://"),
    });
    if (!supported || !standalone) return;

    // Clear the v1 flag that could be set without a prompt ever
    // being presented; only the v2 flag (granted) counts.
    try { localStorage.removeItem(LEGACY_NOTIFICATION_PROMPT_ATTEMPT_KEY); } catch { /* ignore */ }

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

    async function requestNativePrompt() {
      if (requesting || cancelled) return;
      requesting = true;
      let permission: NotificationPermission = "default";
      try {
        permission = await Notification.requestPermission();
      } catch {
        permission = Notification.permission;
      }
      requesting = false;
      if (cancelled) return;
      if (shouldRecordPromptAttempt(permission)) {
        try { localStorage.setItem(NOTIFICATION_PROMPT_ATTEMPT_KEY, "1"); } catch { /* ignore */ }
      }
      if (permission === "granted") {
        gestureCleanup?.();
        await subscribeDevice();
      }
      // "default" (dismissed or never presented) and "denied"
      // record nothing: default stays armed for the next open's
      // first tap; denied is gated by Chrome itself and re-arms
      // if the student resets notifications in site settings.
    }

    function armGestureFallback() {
      if (armed || cancelled) return;
      armed = true;
      const onGesture = () => { void requestNativePrompt(); };
      gestureCleanup = () => {
        for (const event of NOTIFICATION_PROMPT_GESTURE_EVENTS) {
          window.removeEventListener(event, onGesture);
        }
        armed = false;
      };
      for (const event of NOTIFICATION_PROMPT_GESTURE_EVENTS) {
        window.addEventListener(event, onGesture, { passive: true });
      }
    }

    function evaluate(isSignedIn: boolean) {
      if (cancelled || !isSignedIn) return;
      let attempted = false;
      try {
        attempted = promptAttemptRecorded(localStorage.getItem(NOTIFICATION_PROMPT_ATTEMPT_KEY));
      } catch { /* ignore */ }
      const base = { standalone, signedIn: isSignedIn, supported, permission: Notification.permission };
      if (shouldSubscribeSilently(base)) {
        void subscribeDevice();
      } else if (shouldRequestNotificationPermission({ ...base, attempted })) {
        armGestureFallback();
      }
    }

    if (signedIn) {
      evaluate(true);
    } else {
      // Signed-in race: the installed app may first open signed
      // out and sign in without a full reload, so the server
      // layout never mounts this with signedIn. Recheck the
      // session (standalone only) until signed in, then arm.
      const checkSession = async () => {
        try {
          const res = await fetch("/api/chat/unread", { cache: "no-store" });
          if (res.ok && !cancelled) {
            if (sessionTimer) clearInterval(sessionTimer);
            sessionTimer = null;
            evaluate(true);
          }
        } catch { /* offline; next tick retries */ }
      };
      void checkSession();
      sessionTimer = setInterval(() => { void checkSession(); }, 5000);
    }

    return () => {
      cancelled = true;
      gestureCleanup?.();
      if (sessionTimer) clearInterval(sessionTimer);
    };
  }, [signedIn]);

  return null;
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}
