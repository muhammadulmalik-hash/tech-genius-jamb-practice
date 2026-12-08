/**
 * Sentry DSN resolution.
 *
 * The DSN is never hardcoded: it comes from environment variables, set in
 * Vercel once a Sentry project exists. With no DSN set, `Sentry.init`
 * receives `undefined` and the SDK is a no-op — the app runs exactly as
 * before and nothing is sent anywhere.
 *
 * - Browser: NEXT_PUBLIC_SENTRY_DSN (public by design — a DSN is not a
 *   secret, it only identifies the project events go to).
 * - Server / edge: SENTRY_DSN, falling back to NEXT_PUBLIC_SENTRY_DSN so a
 *   single variable is enough if the deploy only sets the public one.
 */
export function getClientSentryDsn(): string | undefined {
  return process.env.NEXT_PUBLIC_SENTRY_DSN || undefined;
}

export function getServerSentryDsn(): string | undefined {
  return process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN || undefined;
}
