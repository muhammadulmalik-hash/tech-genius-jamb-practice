import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { adminEmails } from "@/lib/admin";
import { isAuthorizedCronRequest } from "@/lib/renewalReminder";
import {
  runBenefitEmails,
  type BenefitEmailStore,
} from "@/lib/benefitEmail";

export const dynamic = "force-dynamic";

/**
 * Daily benefit emails for students without an active
 * subscription. Vercel Cron calls this once a day (see "crons"
 * in vercel.json, 08:00 UTC = 09:00 WAT, alongside the renewal
 * reminders); the 48-hour cadence in src/lib/benefitEmail.ts
 * means each student gets at most one benefit email every two
 * days, in rotating templates. Safe against extra/concurrent
 * calls — every send is claimed atomically before sending, so
 * nothing is ever sent twice inside 48 hours.
 *
 * Authorisation follows the renewal-reminders pattern: with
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
  const result = await runBenefitEmails(
    prisma as unknown as BenefitEmailStore,
    { excludedEmails: adminEmails() },
  );
  return NextResponse.json(result);
}

export const GET = handle;
export const POST = handle;
