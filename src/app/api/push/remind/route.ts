import { NextResponse } from "next/server";
import { sendDueReminders } from "@/lib/push.server";

export const dynamic = "force-dynamic";

/**
 * Trigger for the 2-hourly reminders. Called by the scheduler every
 * 2 hours in daytime. Safe against extra calls: each device gets at
 * most one reminder per 2 hours and none outside 7am-9pm WAT.
 * If CRON_SECRET is set in Vercel, callers must send it as a Bearer
 * token; unset, the per-device guard above is the protection.
 */
async function handle(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }
  return NextResponse.json(await sendDueReminders());
}
export const GET = handle;
export const POST = handle;
