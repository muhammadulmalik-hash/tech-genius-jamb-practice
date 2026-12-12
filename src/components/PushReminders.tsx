"use client";

import { useEffect, useState } from "react";

/**
 * Opt-in toggle for push study reminders (every 2 hours, 7am–9pm).
 * Permission is only requested when the student taps Turn on.
 */
export default function PushReminders() {
  const [state, setState] = useState<"loading" | "off" | "on" | "blocked" | "unsupported">("loading");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setState("unsupported");
        return;
      }
      if (Notification.permission === "denied") { setState("blocked"); return; }
      const reg = await navigator.serviceWorker.ready.catch(() => null);
      const sub = await reg?.pushManager.getSubscription().catch(() => null);
      setState(sub ? "on" : "off");
    })();
  }, []);

  async function turnOn() {
    setBusy(true); setNote("");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") { setState(permission === "denied" ? "blocked" : "off"); return; }
      const { publicKey } = await (await fetch("/api/push/subscribe")).json();
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
      });
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sub.toJSON()),
      });
      if (!res.ok) throw new Error("save failed");
      setState("on");
      setNote("Reminders on — every 2 hours between 7am and 9pm.");
    } catch {
      setNote("Could not turn reminders on. Install the app first, then try again.");
    } finally { setBusy(false); }
  }

  async function turnOff() {
    setBusy(true); setNote("");
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }).catch(() => {});
        await sub.unsubscribe().catch(() => {});
      }
      setState("off");
      setNote("Reminders off for this device.");
    } finally { setBusy(false); }
  }

  return (
    <div className="card">
      <h2 className="section-title">Study reminders</h2>
      <p className="mt-3 text-sm leading-relaxed text-slate-600">
        Get a gentle reminder on this phone every 2 hours between 7am and 9pm
        to practise. Turn it off any time.
      </p>
      <div className="mt-4">
        {state === "loading" && <p className="text-sm text-slate-500">Checking this device…</p>}
        {state === "unsupported" && (
          <p className="text-sm text-slate-600">
            Reminders need the installed app. Install it from the Offline Packs page first.
          </p>
        )}
        {state === "blocked" && (
          <p className="text-sm text-slate-600">
            Notifications are blocked for this app. Allow them in your phone
            settings, then come back here.
          </p>
        )}
        {state === "off" && (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={turnOn}>
            Turn on reminders
          </button>
        )}
        {state === "on" && (
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={turnOff}>
            Turn off reminders
          </button>
        )}
        {note && <p className="mt-3 text-sm font-semibold text-tg-blue-deep">{note}</p>}
      </div>
    </div>
  );
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}
