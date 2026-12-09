/**
 * GET /api/admin/funnel — the funnel readout as JSON.
 *
 * The owner reads it with curl (after the deploy, with the token
 * set in Vercel as FUNNEL_REPORT_TOKEN):
 *
 *   curl -H "x-funnel-token: <token>" \
 *     "https://techgeniusjambpractice.com/api/admin/funnel?from=2026-12-01&to=2026-12-31"
 *
 * - No token configured in the environment → 503 (fail closed:
 *   the report is never served without a token to check against).
 * - Wrong or missing `x-funnel-token` header → 401. The comparison
 *   is timing-safe, like the PKCE check in googleAuth.
 * - `from` / `to` are optional ISO dates bounding signups; a value
 *   that is not a date → 400.
 * - No account storage (DATABASE_URL missing) → 503.
 *
 * There is deliberately no page and no session check here: the
 * token IS the check, and the route reads only — it writes nothing.
 * Keep the token out of the repo, out of chat, and out of any
 * link: it travels in a header only.
 */

import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { buildFunnelReport } from "@/lib/funnel";

function tokensMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** An ISO date (YYYY-MM-DD or a full timestamp); null when unparsable. */
function parseDateParam(value: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export async function GET(request: Request) {
  const expected = process.env.FUNNEL_REPORT_TOKEN?.trim();
  if (!expected) {
    return NextResponse.json(
      { error: "Funnel reporting is not configured." },
      { status: 503 },
    );
  }
  if (!tokensMatch(request.headers.get("x-funnel-token") ?? "", expected)) {
    return NextResponse.json({ error: "Not authorized." }, { status: 401 });
  }
  const url = new URL(request.url);
  const fromRaw = url.searchParams.get("from");
  const toRaw = url.searchParams.get("to");
  const from = parseDateParam(fromRaw);
  const to = parseDateParam(toRaw);
  if ((fromRaw && !from) || (toRaw && !to)) {
    return NextResponse.json(
      { error: "from and to must be dates (YYYY-MM-DD)." },
      { status: 400 },
    );
  }
  const report = await buildFunnelReport({
    from: from ?? undefined,
    to: to ?? undefined,
  });
  if (!report) {
    return NextResponse.json(
      { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
      { status: 503 },
    );
  }
  return NextResponse.json(report);
}
