import * as Sentry from "@sentry/nextjs";
import { getClientSentryDsn } from "./lib/sentryDsn";
import { filterClarityTagEvents } from "./lib/sentryEventFilter";

Sentry.init({
  // No DSN set yet (see src/lib/sentryDsn.ts): Sentry stays a no-op and
  // nothing is sent until NEXT_PUBLIC_SENTRY_DSN is set in Vercel.
  dsn: getClientSentryDsn(),

  // Drop errors from the Microsoft Clarity analytics tag (Sentry issue
  // TECH-GENIUS-JAMB-PRACTICE-2). The tag's minified script throws a
  // generic TypeError on some page loads; it is not app code and the page
  // renders fine, so the events are noise. The filter matches on stack
  // frame filenames only, never on the error message.
  beforeSend: filterClarityTagEvents,

  // Tracing: 100% of transactions in dev, 10% in production. Adjust from
  // Sentry usage stats if traffic grows.
  tracesSampleRate: process.env.NODE_ENV === "development" ? 1.0 : 0.1,
});

// Track client-side navigation timing in Sentry.
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
