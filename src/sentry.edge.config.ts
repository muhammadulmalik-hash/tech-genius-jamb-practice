import * as Sentry from "@sentry/nextjs";
import { getServerSentryDsn } from "./lib/sentryDsn";

Sentry.init({
  // No DSN set yet (see src/lib/sentryDsn.ts): Sentry stays a no-op and
  // nothing is sent until SENTRY_DSN (or NEXT_PUBLIC_SENTRY_DSN) is set
  // in Vercel.
  dsn: getServerSentryDsn(),

  // Tracing: 100% of transactions in dev, 10% in production.
  tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
});
