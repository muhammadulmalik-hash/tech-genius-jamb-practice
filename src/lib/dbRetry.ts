/**
 * Retry a database operation once when — and only when — it fails
 * because the connection died.
 *
 * Sentry issue #4 (2026-12-09 16:00 WAT): a student's question
 * fetch on GET /api/exam-questions failed with a
 * PrismaClientUnknownRequestError — Postgres 08P01 "server conn
 * crashed?" — inside the session lookup. The free Prisma tier
 * allows only 10 connections and the code runs max: 1 per Vercel
 * instance (see ./prisma), so each instance holds a single
 * connection; when the tier kills an idle one, the next query on
 * it dies with exactly this error. It is transient — the same
 * query on a fresh connection succeeds — so a single retry makes
 * the whole class of failure invisible to the student.
 *
 * Only connection errors are retried. A real error — a missing
 * record, a validation failure, a unique-constraint violation —
 * is thrown straight back, exactly once, because retrying it
 * would be wrong. And the retry happens at most once: a second
 * failure is returned as-is, so a genuinely-down database never
 * piles up waiting requests.
 *
 * The retry is safe for the call sites it wraps because they are
 * reads, or idempotent writes: re-recording an already-viewed
 * question index writes the same value again (see
 * recordQuestionView in ./examSession), so even a retry after a
 * write that landed but whose response was lost changes nothing.
 */

/** Prisma / Postgres codes that mean "the connection died". */
const CONNECTION_ERROR_CODES = new Set([
  "P1001", // Can't reach database server
  "P1002", // Database server was reached but timed out
  "P1017", // Server has closed the connection
  "P2037", // Too many connections
  "08P01", // Postgres: connection terminated unexpectedly
]);

/** Message fragments (lower-cased) that mean the same thing, for
 * errors that carry no code — Prisma wraps the raw driver error
 * as an unknown request error, so the 08P01 and the driver's own
 * wording only survive in the message. */
const CONNECTION_ERROR_PATTERNS = [
  "08p01",
  "server conn crashed",
  "connection terminated",
  "connection timed out",
  "connection timeout",
  "can't reach database server",
  "database server was reached but timed out",
  "server has closed the connection",
  "too many connections",
];

/**
 * True when this error is a dead connection — whether it carries
 * a Prisma code, a Postgres code, or only the driver's wording
 * in its message. Prisma wraps the raw driver error, so the check
 * walks the error and its cause chain a couple of levels deep.
 */
export function isConnectionError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 3 && current !== null && typeof current === "object"; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && CONNECTION_ERROR_CODES.has(code)) return true;
    const message = (current as { message?: unknown }).message;
    if (typeof message === "string") {
      const lower = message.toLowerCase();
      if (CONNECTION_ERROR_PATTERNS.some((pattern) => lower.includes(pattern))) return true;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * Run `operation`, and if it fails with a connection error, run
 * it exactly once more on a fresh connection from the pool. Any
 * other error — or a second connection failure — is thrown as-is.
 */
export async function withDbRetry<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (!isConnectionError(error)) throw error;
    return await operation();
  }
}
