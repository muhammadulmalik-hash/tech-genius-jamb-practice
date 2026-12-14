"use client";

import { useEffect } from "react";
import {
  isStandaloneDisplay,
  shouldRequestNotificationPermission,
  shouldSubscribeSilently,
} from "@/lib/push";

const ATTEMPTED_KEY = "tg-notification-prompt-attempted";

/**
 * Notifications opt-in, owner's design: NO notifications button
 * anywhere and NO custom popup. On first open of the installed
 * app (standalone), signed in, the phone's own native permission
 * prompt is triggered directly. Allow enables BOTH JAMB study
 * reminders and chatroom message push (one subscription);
 * deny/dismiss means no notifications at all. The plain website
 * in a normal browser never prompts. Turning off later is via
 * the phone's app notification settings only.
 *
 * Some browsers ignore a permission request made without a user
 * gesture, so if the on-load request comes back undecided, it is
 * retried once on the student's first tap anywhere in the app —
 * still no visible button or popup. The attempt is recorded so
 * the student is never nagged on later opens.
 */
export default function NotificationPrompt() {
  useEffect(() => {
    let cancelled = false;
    let gestureCleanup: (() => void) | null = null;

    const supported =
      "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    const standalone = isStandaloneDisplay({
      displayModeStandalone: window.matchMedia("(display-mode: standalone)").matches,
      navigatorStandalone: (navigator as { standalone?: boolean }).standalone,
    });
    if (!supported || !standalone) return;

    async function subscribeDevice() {
      try {
        const reg = await navigator.serviceWorker.ready;
        const existing = await reg.pushManager.getSubscription().catch(() => null);
        if (existing) {
          // Re-save so the subscription follows the signed-in
          // account on this device (e.g. shared phone).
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

    async function requestNativePrompt(fromGesture: boolean) {
      let permission: NotificationPermission = "default";
      try {
        permission = await Notification.requestPermission();
      } catch {
        permission = Notification.permission;
      }
      if (cancelled) return;
      if (permission === "granted") {
        localStorage.setItem(ATTEMPTED_KEY, "1");
        await subscribeDevice();
        return;
      }
      if (permission === "denied" || fromGesture) {
        // Decided (or dismissed after a real tap): never nag.
        localStorage.setItem(ATTEMPTED_KEY, "1");
        return;
      }
      // Undecided after the on-load request — likely blocked
      // for lack of a user gesture. Retry once on first tap.
      const onGesture = () => {
        gestureCleanup?.();
        void requestNativePrompt(true);
      };
      gestureCleanup = () => {
        window.removeEventListener("pointerdown", onGesture);
        window.removeEventListener("keydown", onGesture);
      };
      window.addEventListener("pointerdown", onGesture, { once: true });
      window.addEventListener("keydown", onGesture, { once: true });
    }

    const attempted = localStorage.getItem(ATTEMPTED_KEY) === "1";
    const base = { standalone, signedIn: true, supported, permission: Notification.permission };
    if (shouldSubscribeSilently(base)) {
      void subscribeDevice();
    } else if (shouldRequestNotificationPermission({ ...base, attempted })) {
      void requestNativePrompt(false);
    }

    return () => {
      cancelled = true;
      gestureCleanup?.();
    };
  }, []);

  return null;
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}
