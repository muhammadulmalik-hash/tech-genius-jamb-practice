import * as Sentry from "@sentry/nextjs";
import { getClientSentryDsn } from "./lib/sentryDsn";

Sentry.init({
  // No DSN set yet (see src/lib/sentryDsn.ts): Sentry stays a no-op and
  // nothing is sent until NEXT_PUBLIC_SENTRY_DSN is set in Vercel.
  dsn: getClientSentryDsn(),

  // Tracing: 100% of transactions in dev, 10% in production. Adjust from
  // Sentry usage stats if traffic grows.
  tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
});

// Track client-side navigation timing in Sentry.
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
