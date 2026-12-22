import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { adminEmails } from "@/lib/admin";
import {
  isAuthorizedCronRequest,
  runRenewalReminders,
  type RenewalReminderStore,
} from "@/lib/renewalReminder";

export const dynamic = "force-dynamic";

/**
 * Daily subscription-expiry renewal reminders. Vercel Cron
 * calls this once a day (see "crons" in vercel.json, 08:00 UTC
 * = 09:00 WAT): students ending in about two days and students
 * ending within a day each get one branded email per period.
 * Safe against extra/concurrent calls — every reminder is
 * claimed under a unique constraint before sending, so nothing
 * is ever sent twice (see src/lib/renewalReminder.ts).
 *
 * Authorisation follows the push-reminders pattern: with
 * CRON_SECRET set in Vercel, a Bearer token is required
 * (Vercel Cron sends it automatically); until then only
 * requests carrying Vercel Cron's schedule header pass, and a
 * plain unauthenticated call is rejected.
 */
async function handle(req: Request) {
  if (!isAuthorizedCronRequest(req.headers)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  if (!prisma) {
    return NextResponse.json(
      { error: "Database not configured." },
      { status: 503 },
    );
  }
  const result = await runRenewalReminders(
    prisma as unknown as RenewalReminderStore,
    { excludedEmails: adminEmails() },
  );
  return NextResponse.json(result);
}

export const GET = handle;
export const POST = handle;
