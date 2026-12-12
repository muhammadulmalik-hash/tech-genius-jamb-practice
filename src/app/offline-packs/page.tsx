import type { Metadata } from "next";
import OfflinePacks from "@/components/OfflinePacks";
import { requireUser } from "@/lib/gating";

export const metadata: Metadata = {
  title: "Offline Packs | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

/**
 * Offline packs: small, account-bound, expiring downloads for
 * studying with no data. Web/PWA version — see
 * PHASE3-MANIFEST.txt for what the APK version still needs.
 */
export default async function OfflinePacksPage() {
  const user = await requireUser("/offline-packs");
  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Offline Packs</h1>
      </div>
      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
        Download a small pack while you have data, practise with none, and your answers sync
        when data returns. Packs are tied to your account and expire on their own — a free
        rotating pack every week, topic packs and a full mock session for subscribers.
      </p>
      <OfflinePacks userId={user.id} />
    </div>
  );
}
