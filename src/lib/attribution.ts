/**
 * UTM attribution — which marketing link brought the student here.
 *
 * The daily marketing posts carry tagged links (see the marketing
 * goal's UTM spec): every link has utm_source (facebook /
 * nairaland), utm_medium (group / profile / thread) and
 * utm_campaign (jamb-practice / cbt / school-management /
 * web-design). This module is the app side of that:
 *
 * - On landing, `AttributionCapture` (mounted in the root layout)
 *   reads the address for utm_* values and stores them in the
 *   `tg_attribution` cookie for 30 days — one subscription month.
 *   The FIRST link wins: a later visit from another channel never
 *   overwrites it, and a visit with no utm_* values stores nothing.
 * - At sign-up (email route and Google callback) the cookie is
 *   read and stored on the User row (utmSource / utmMedium /
 *   utmCampaign — see the 20261209180000_add_user_attribution
 *   migration). Accounts created without a tagged link keep nulls:
 *   direct visit, search, or the native app.
 * - The funnel (see ./funnel) groups signups and later stages by
 *   those three fields, so a paying subscriber can be credited to
 *   the post that brought them.
 *
 * Nothing here changes what the student sees or pays: no prices,
 * no paywall logic, no trial rules — attribution is recorded
 * silently beside sign-up.
 */

/** The first-party cookie that carries the landing attribution. */
export const ATTRIBUTION_COOKIE = "tg_attribution";
/** One subscription month: the cookie outlives the decision to pay. */
export const ATTRIBUTION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
/** A marketing tag is a short slug, never an essay. */
export const ATTRIBUTION_VALUE_MAX_LENGTH = 100;

export type Attribution = {
  source: string | null;
  medium: string | null;
  campaign: string | null;
};

export const EMPTY_ATTRIBUTION: Attribution = {
  source: null,
  medium: null,
  campaign: null,
};

export function hasAttribution(attribution: Attribution): boolean {
  return (
    attribution.source !== null ||
    attribution.medium !== null ||
    attribution.campaign !== null
  );
}

/**
 * One tag value, cleaned for storage: trimmed, control characters
 * dropped, capped at 100 characters. Anything empty or missing
 * becomes null — there is no "unknown" string to filter later.
 */
export function sanitizeAttributionValue(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!cleaned) return null;
  return cleaned.slice(0, ATTRIBUTION_VALUE_MAX_LENGTH);
}

/**
 * The utm_* values in an address (a query string or URLSearchParams).
 * Only the three marketing tags are read; anything else in the
 * address is ignored.
 */
export function parseAttributionFromSearch(search: string | URLSearchParams): Attribution {
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  return {
    source: sanitizeAttributionValue(params.get("utm_source")),
    medium: sanitizeAttributionValue(params.get("utm_medium")),
    campaign: sanitizeAttributionValue(params.get("utm_campaign")),
  };
}

/**
 * The tg_attribution cookie out of a Cookie header (a request's
 * `cookie` header, or document.cookie — both are the same
 * semicolon-separated form). A missing, malformed or foreign
 * cookie is empty attribution, never an error.
 */
export function readAttributionCookie(cookieHeader: string | null | undefined): Attribution {
  if (!cookieHeader) return EMPTY_ATTRIBUTION;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== ATTRIBUTION_COOKIE) continue;
    return parseAttributionCookieValue(part.slice(eq + 1).trim());
  }
  return EMPTY_ATTRIBUTION;
}

/**
 * One tg_attribution cookie value on its own — the JSON the
 * capture component stored. Used where the cookie jar already
 * extracted the value (Next.js `cookies().get(...)`); see
 * readAttributionCookie for the full-header form.
 */
export function parseAttributionCookieValue(raw: string | null | undefined): Attribution {
  if (!raw) return EMPTY_ATTRIBUTION;
  try {
    const decoded: unknown = JSON.parse(decodeURIComponent(raw));
    if (!decoded || typeof decoded !== "object") return EMPTY_ATTRIBUTION;
    const record = decoded as Record<string, unknown>;
    return {
      source: sanitizeAttributionValue(typeof record.source === "string" ? record.source : null),
      medium: sanitizeAttributionValue(typeof record.medium === "string" ? record.medium : null),
      campaign: sanitizeAttributionValue(
        typeof record.campaign === "string" ? record.campaign : null,
      ),
    };
  } catch {
    return EMPTY_ATTRIBUTION;
  }
}

/**
 * The Set-Cookie value for first-touch attribution: JSON in one
 * cookie, readable by the server on the next request. `secure`
 * is true on https (the live site) so the cookie is never sent
 * over plain http; local development over http leaves it off.
 */
export function buildAttributionCookie(attribution: Attribution, secure: boolean): string {
  const value = encodeURIComponent(
    JSON.stringify({
      source: attribution.source,
      medium: attribution.medium,
      campaign: attribution.campaign,
    }),
  );
  return (
    `${ATTRIBUTION_COOKIE}=${value}; Max-Age=${ATTRIBUTION_MAX_AGE_SECONDS}; ` +
    `Path=/; SameSite=Lax${secure ? "; Secure" : ""}`
  );
}

/** The three User fields, as a Prisma `data` object. Empty when
 * there is no attribution to store, so a create without a tagged
 * link sends no extra fields (the columns default to null). */
export type AttributionFields = {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
};

export function toAttributionFields(attribution: Attribution): Partial<AttributionFields> {
  if (!hasAttribution(attribution)) return {};
  return {
    utmSource: attribution.source,
    utmMedium: attribution.medium,
    utmCampaign: attribution.campaign,
  };
}

/**
 * First touch wins, per field: merge an incoming landing over an
 * existing account, filling only the blanks. Returns null when
 * nothing would change, so the caller can skip the update.
 * A missing value counts as blank, the same as null.
 */
export function attributionFillBlanks(
  existing: Attribution,
  incoming: Attribution,
): AttributionFields | null {
  const current: Attribution = {
    source: existing.source ?? null,
    medium: existing.medium ?? null,
    campaign: existing.campaign ?? null,
  };
  const merged: Attribution = {
    source: current.source ?? incoming.source,
    medium: current.medium ?? incoming.medium,
    campaign: current.campaign ?? incoming.campaign,
  };
  if (
    merged.source === current.source &&
    merged.medium === current.medium &&
    merged.campaign === current.campaign
  ) {
    return null;
  }
  return {
    utmSource: merged.source,
    utmMedium: merged.medium,
    utmCampaign: merged.campaign,
  };
}
