import { describe, expect, it, vi } from "vitest";
import {
  buildUsersCsv,
  resendContactsUrl,
  splitName,
  syncAllContactsToResend,
  syncContactToResend,
} from "./resendAudience";

const ENV = { RESEND_API_KEY: "re_test" } as Record<string, string | undefined>;

describe("resend audience sync", () => {
  it("splits names for Resend contact fields", () => {
    expect(splitName("Ada Lovelace Byron")).toEqual({
      first_name: "Ada",
      last_name: "Lovelace Byron",
    });
    expect(splitName("Ada")).toEqual({ first_name: "Ada" });
    expect(splitName("  ")).toEqual({});
    expect(splitName(null)).toEqual({});
  });

  it("uses the audience endpoint only when an audience id is set", () => {
    expect(resendContactsUrl(ENV)).toBe("https://api.resend.com/contacts");
    expect(
      resendContactsUrl({ ...ENV, RESEND_AUDIENCE_ID: "aud_1" } as Record<string, string | undefined>),
    ).toBe("https://api.resend.com/audiences/aud_1/contacts");
  });

  it("creates a subscribed contact with the API key", async () => {
    const fetchFn = vi.fn(async () => new Response("{}", { status: 201 }));
    const result = await syncContactToResend(
      { email: "Student@Example.com", name: "Ada Lovelace" },
      fetchFn as never,
      ENV,
    );
    expect(result).toEqual({ status: "synced" });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/contacts");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer re_test");
    expect(JSON.parse(String(init.body))).toEqual({
      email: "student@example.com",
      first_name: "Ada",
      last_name: "Lovelace",
      unsubscribed: false,
    });
  });

  it("treats already-in-audience as done, and never throws", async () => {
    const conflict = vi.fn(async () => new Response("{}", { status: 409 }));
    expect(
      await syncContactToResend({ email: "a@b.com" }, conflict as never, ENV),
    ).toEqual({ status: "exists" });
    const boom = vi.fn(async () => {
      throw new Error("network");
    });
    expect(await syncContactToResend({ email: "a@b.com" }, boom as never, ENV)).toEqual({
      status: "failed",
    });
  });

  it("is a no-op without an API key", async () => {
    const fetchFn = vi.fn();
    expect(
      await syncContactToResend(
        { email: "a@b.com" },
        fetchFn as never,
        {} as Record<string, string | undefined>,
      ),
    ).toEqual({ status: "skipped" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("backfill counts every outcome", async () => {
    let call = 0;
    const fetchFn = vi.fn(async () =>
      new Response("{}", { status: [201, 409, 500][call++] }),
    );
    const result = await syncAllContactsToResend(
      [{ email: "a@b.com" }, { email: "c@d.com" }, { email: "e@f.com" }],
      fetchFn as never,
      ENV,
    );
    expect(result).toEqual({ total: 3, synced: 1, exists: 1, skipped: 0, failed: 1 });
  });
});

describe("admin users CSV export", () => {
  it("exports every user with verification and joined date", () => {
    const csv = buildUsersCsv([
      {
        email: "ada@example.com",
        name: 'Ada "Countess" Lovelace',
        emailVerified: true,
        course: "Medicine",
        utmSource: "facebook",
        utmCampaign: "jamb-practice",
        createdAt: new Date("2026-12-01T10:00:00Z"),
        subscriptionEndsAt: null,
      },
      {
        email: "bola@example.com",
        name: "=2+2",
        emailVerified: false,
        course: null,
        utmSource: null,
        utmCampaign: null,
        createdAt: new Date("2026-12-02T10:00:00Z"),
        subscriptionEndsAt: new Date("2027-01-02T10:00:00Z"),
      },
    ]);
    const lines = csv.trim().split("\n");
    expect(lines[0]).toBe(
      "email,name,email_verified,joined,course,source,campaign,subscription_ends",
    );
    expect(lines[1]).toContain('"ada@example.com"');
    expect(lines[1]).toContain('"Ada ""Countess"" Lovelace"');
    expect(lines[1]).toContain('"yes"');
    // A chosen course is exported exactly as stored.
    expect(lines[1]).toContain('"Medicine"');
    // Formula-looking names are neutralised for spreadsheets.
    expect(lines[2]).toContain(`"'=2+2"`);
    expect(lines[2]).toContain('"no"');
    // No course picked reads "Not set", never a blank cell.
    expect(lines[2]).toContain('"Not set"');
  });

  it("reads a whitespace-only course as Not set", () => {
    const csv = buildUsersCsv([
      {
        email: "chidi@example.com",
        name: "Chidi",
        emailVerified: true,
        course: "   ",
        utmSource: null,
        utmCampaign: null,
        createdAt: new Date("2026-12-03T10:00:00Z"),
        subscriptionEndsAt: null,
      },
    ]);
    expect(csv).toContain('"Not set"');
  });
});
