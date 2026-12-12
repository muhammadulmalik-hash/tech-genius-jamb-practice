"use client";

/**
 * Short offline guide + one-click PWA install.
 * Uses the browser's beforeinstallprompt when offered;
 * otherwise the button reveals the menu steps for the device.
 */

import { useEffect, useRef, useState } from "react";
import {
  OFFLINE_GUIDE_STEPS,
  installFallback,
  installPlatform,
  isInstalledApp,
  type InstallPlatform,
} from "@/lib/installGuide";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function OfflineGuide() {
  const promptRef = useRef<InstallPromptEvent | null>(null);
  const [canInstall, setCanInstall] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [showFallback, setShowFallback] = useState(false);
  const [platform, setPlatform] = useState<InstallPlatform>("other");

  useEffect(() => {
    setPlatform(installPlatform(navigator.userAgent));
    const nav = navigator as Navigator & { standalone?: boolean };
    setInstalled(
      isInstalledApp(window.matchMedia("(display-mode: standalone)").matches, nav.standalone === true),
    );
    const onPrompt = (event: Event) => {
      event.preventDefault();
      promptRef.current = event as InstallPromptEvent;
      setCanInstall(true);
    };
    const onInstalled = () => {
      setInstalled(true);
      setCanInstall(false);
      setShowFallback(false);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function install() {
    const prompt = promptRef.current;
    if (!prompt) {
      setShowFallback(true);
      return;
    }
    await prompt.prompt();
    const choice = await prompt.userChoice;
    promptRef.current = null;
    setCanInstall(false);
    if (choice.outcome === "accepted") setInstalled(true);
    else setShowFallback(true);
  }

  return (
    <section className="card mt-4" aria-label="How offline packs work">
      <h2 className="font-bold">How it works</h2>
      {installed ? (
        <p className="mt-3 text-sm font-bold">✓ App installed — you are ready for offline practice.</p>
      ) : (
        <button
          className="btn btn-primary mt-3 min-h-11 w-full sm:w-auto"
          onClick={() => void install()}
        >
          {canInstall ? "Install app — one tap" : "Install app"}
        </button>
      )}
      {!installed && (showFallback || platform === "ios") && (
        <p className="mt-2 text-sm text-slate-600">{installFallback(platform)}</p>
      )}
      <ol className="mt-3 space-y-1.5 text-sm leading-relaxed text-slate-700">
        {OFFLINE_GUIDE_STEPS.map((step, i) => (
          <li key={step} className="flex gap-2">
            <span className="font-bold">{i + 1}.</span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-sm text-slate-600">
        Maximum 5 packs. Deleting a pack — or letting it expire — frees its slot.
      </p>
    </section>
  );
}
