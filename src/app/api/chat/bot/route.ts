import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { isAdminEmail } from "@/lib/admin";
import { validateBotToggle } from "@/lib/chatBot";
import { getBotStatus, setWelcomeEnabled } from "@/lib/chatBot.server";

/** Admin-only Tech Genius Bot On/Off switch for first-message
 * welcomes. Students never see it; non-admins get 403. */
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
  const toggle = validateBotToggle(input);
  if (!toggle.ok) return NextResponse.json({ error: toggle.error }, { status: 400 });
  return NextResponse.json({ ok: true, bot: await setWelcomeEnabled(toggle.welcomeEnabled) });
}
