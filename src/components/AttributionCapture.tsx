"use client";

import { useEffect } from "react";
import {
  buildAttributionCookie,
  hasAttribution,
  parseAttributionFromSearch,
  readAttributionCookie,
} from "@/lib/attribution";

/**
 * First-touch UTM capture, mounted once in the root layout.
 *
 * When a student lands on any page carrying utm_source / utm_medium /
 * utm_campaign (the tagged links in the daily marketing posts) and
 * no tg_attribution cookie exists yet, the values are stored in
 * that cookie for 30 days. The first link wins — a later visit
 * from another channel never overwrites it — and a visit with no
 * utm_* values stores nothing. The cookie is first-party, so the
 * sign-up routes read it server-side and store it on the account
 * (see src/lib/attribution.ts).
 *
 * A failure here is silently ignored: attribution is a progressive
 * enhancement, and the site works fine without it.
 */
export default function AttributionCapture() {
  useEffect(() => {
    try {
      if (hasAttribution(readAttributionCookie(document.cookie))) return;
      const attribution = parseAttributionFromSearch(window.location.search);
      if (!hasAttribution(attribution)) return;
      document.cookie = buildAttributionCookie(
        attribution,
        window.location.protocol === "https:",
      );
    } catch {
      // Never break the page over attribution.
    }
  }, []);
  return null;
}
