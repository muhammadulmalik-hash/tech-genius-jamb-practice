import { describe, expect, it } from "vitest";
import {
  ATTRIBUTION_COOKIE,
  ATTRIBUTION_MAX_AGE_SECONDS,
  attributionFillBlanks,
  buildAttributionCookie,
  EMPTY_ATTRIBUTION,
  hasAttribution,
  parseAttributionCookieValue,
  parseAttributionFromSearch,
  readAttributionCookie,
  sanitizeAttributionValue,
  toAttributionFields,
} from "./attribution";

describe("sanitizeAttributionValue", () => {
  it("trims, drops control characters and caps at 100 characters", () => {
    expect(sanitizeAttributionValue("  facebook  ")).toBe("facebook");
    expect(sanitizeAttributionValue("nairaland\u0000thread")).toBe("nairalandthread");
    expect(sanitizeAttributionValue("x".repeat(150))).toBe("x".repeat(100));
    expect(sanitizeAttributionValue("")).toBeNull();
    expect(sanitizeAttributionValue("   ")).toBeNull();
    expect(sanitizeAttributionValue(null)).toBeNull();
    expect(sanitizeAttributionValue(undefined)).toBeNull();
  });
});

describe("parseAttributionFromSearch", () => {
  it("reads only the three utm tags", () => {
    expect(
      parseAttributionFromSearch(
        "?utm_source=facebook&utm_medium=group&utm_campaign=jamb-practice&foo=bar",
      ),
    ).toEqual({ source: "facebook", medium: "group", campaign: "jamb-practice" });
  });

  it("is empty attribution without utm tags", () => {
    expect(parseAttributionFromSearch("?subject=mathematics")).toEqual(EMPTY_ATTRIBUTION);
    expect(parseAttributionFromSearch("")).toEqual(EMPTY_ATTRIBUTION);
    expect(hasAttribution(parseAttributionFromSearch("?utm_source="))).toBe(false);
  });

  it("accepts a URLSearchParams object", () => {
    expect(
      parseAttributionFromSearch(new URLSearchParams("utm_source=nairaland&utm_medium=thread")),
    ).toEqual({ source: "nairaland", medium: "thread", campaign: null });
  });
});

describe("attribution cookie round-trip", () => {
  it("writes a cookie the server can read back", () => {
    const attribution = { source: "facebook", medium: "group", campaign: "jamb-practice" };
    const cookie = buildAttributionCookie(attribution, true);
    expect(cookie.startsWith(`${ATTRIBUTION_COOKIE}=`)).toBe(true);
    expect(cookie).toContain(`Max-Age=${ATTRIBUTION_MAX_AGE_SECONDS}`);
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("; Secure");
    expect(readAttributionCookie(cookie)).toEqual(attribution);
  });

  it("leaves Secure off over plain http (local development)", () => {
    expect(buildAttributionCookie(EMPTY_ATTRIBUTION, false)).not.toContain("; Secure");
  });

  it("reads the cookie out of a full Cookie header", () => {
    const cookie = buildAttributionCookie(
      { source: "nairaland", medium: "thread", campaign: "jamb-practice" },
      true,
    );
    const header = `session=abc123; ${cookie}; other=1`;
    expect(readAttributionCookie(header)).toEqual({
      source: "nairaland",
      medium: "thread",
      campaign: "jamb-practice",
    });
  });

  it("is empty attribution for a missing, malformed or foreign cookie", () => {
    expect(readAttributionCookie(null)).toEqual(EMPTY_ATTRIBUTION);
    expect(readAttributionCookie("session=abc")).toEqual(EMPTY_ATTRIBUTION);
    expect(readAttributionCookie(`${ATTRIBUTION_COOKIE}=not-json`)).toEqual(EMPTY_ATTRIBUTION);
    expect(readAttributionCookie(`${ATTRIBUTION_COOKIE}=${encodeURIComponent("[1,2]")}`)).toEqual(
      EMPTY_ATTRIBUTION,
    );
  });

  it("parses a bare cookie value (Next.js cookies().get form)", () => {
    const cookie = buildAttributionCookie(
      { source: "facebook", medium: "group", campaign: "jamb-practice" },
      true,
    );
    const value = cookie.split(";")[0]?.split("=")[1] ?? "";
    expect(parseAttributionCookieValue(value)).toEqual({
      source: "facebook",
      medium: "group",
      campaign: "jamb-practice",
    });
    expect(parseAttributionCookieValue(null)).toEqual(EMPTY_ATTRIBUTION);
    expect(parseAttributionCookieValue("not-json")).toEqual(EMPTY_ATTRIBUTION);
  });
});

describe("toAttributionFields / attributionFillBlanks", () => {
  it("maps attribution onto the three User fields", () => {
    expect(
      toAttributionFields({ source: "facebook", medium: "profile", campaign: "cbt" }),
    ).toEqual({ utmSource: "facebook", utmMedium: "profile", utmCampaign: "cbt" });
  });

  it("sends no fields when there is no attribution to store", () => {
    expect(toAttributionFields(EMPTY_ATTRIBUTION)).toEqual({});
  });

  it("fills only the blanks — first touch wins per field", () => {
    expect(
      attributionFillBlanks(
        { source: "facebook", medium: null, campaign: null },
        { source: "nairaland", medium: "thread", campaign: "jamb-practice" },
      ),
    ).toEqual({ utmSource: "facebook", utmMedium: "thread", utmCampaign: "jamb-practice" });
  });

  it("returns null when nothing would change", () => {
    expect(
      attributionFillBlanks(
        { source: "facebook", medium: "group", campaign: "jamb-practice" },
        { source: "nairaland", medium: "thread", campaign: "jamb-practice" },
      ),
    ).toBeNull();
    expect(attributionFillBlanks(EMPTY_ATTRIBUTION, EMPTY_ATTRIBUTION)).toBeNull();
  });
});
