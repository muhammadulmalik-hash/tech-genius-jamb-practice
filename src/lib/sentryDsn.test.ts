import { describe, expect, it } from "vitest";
import { getClientSentryDsn, getServerSentryDsn } from "./sentryDsn";

describe("Sentry DSN wiring", () => {
  it("returns undefined when no DSN env vars are set (Sentry stays a no-op)", () => {
    delete process.env.NEXT_PUBLIC_SENTRY_DSN;
    delete process.env.SENTRY_DSN;
    expect(getClientSentryDsn()).toBeUndefined();
    expect(getServerSentryDsn()).toBeUndefined();
  });

  it("reads the client DSN from NEXT_PUBLIC_SENTRY_DSN", () => {
    process.env.NEXT_PUBLIC_SENTRY_DSN =
      "https://publickey@o0.ingest.sentry.io/0";
    expect(getClientSentryDsn()).toBe(
      "https://publickey@o0.ingest.sentry.io/0",
    );
    // The server falls back to the public DSN when SENTRY_DSN is unset.
    delete process.env.SENTRY_DSN;
    expect(getServerSentryDsn()).toBe(
      "https://publickey@o0.ingest.sentry.io/0",
    );
  });

  it("prefers SENTRY_DSN over the public DSN on the server", () => {
    process.env.NEXT_PUBLIC_SENTRY_DSN =
      "https://publickey@o0.ingest.sentry.io/0";
    process.env.SENTRY_DSN = "https://serverkey@o0.ingest.sentry.io/0";
    expect(getServerSentryDsn()).toBe(
      "https://serverkey@o0.ingest.sentry.io/0",
    );
    expect(getClientSentryDsn()).toBe(
      "https://publickey@o0.ingest.sentry.io/0",
    );
  });
});
