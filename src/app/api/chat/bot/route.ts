import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin";
import { validateBotDuration } from "@/lib/chatBot";
import { getBotStatus, startBotSession, stopBotSession } from "@/lib/chatBot.server";

/** Admin-only Tech Genius Bot session controls. Students never
 * see these controls and the server refuses non-admins. */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!isAdminEmail(me.email))
    return NextResponse.json({ error: "Only an admin can control the bot." }, { status: 403 });
  return NextResponse.json({ bot: await getBotStatus() });
}

export async function POST(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Chat is not set up yet." }, { status: 503 });
  const me = await getCurrentUser();
  if (!me) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!isAdminEmail(me.email))
    return NextResponse.json({ error: "Only an admin can control the bot." }, { status: 403 });
  let input: unknown;
  try { input = await request.json(); } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const action = (input as { action?: unknown } | null)?.action;
  if (action === "stop") return NextResponse.json({ ok: true, bot: await stopBotSession() });
  if (action === "start") {
    const duration = validateBotDuration((input as { durationMinutes?: unknown }).durationMinutes);
    if (!duration.ok) return NextResponse.json({ error: duration.error }, { status: 400 });
    return NextResponse.json({ ok: true, bot: await startBotSession(me.id, duration.minutes) });
  }
  return NextResponse.json({ error: "Choose start or stop." }, { status: 400 });
}
