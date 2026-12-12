import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parseSubscription } from "@/lib/push";
import { getVapidKeys } from "@/lib/push.server";

/** Public VAPID key the browser needs to subscribe. */
export async function GET() {
  const keys = await getVapidKeys();
  if (!keys) return NextResponse.json({ error: "Unavailable." }, { status: 503 });
  return NextResponse.json({ publicKey: keys.publicKey });
}

/** Opt this device in to 2-hourly study reminders. */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || !prisma) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const sub = parseSubscription(await req.json().catch(() => null));
  if (!sub) return NextResponse.json({ error: "Invalid subscription." }, { status: 400 });
  await prisma.pushSubscription.upsert({
    where: { endpoint: sub.endpoint },
    create: { userId: user.id, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth },
    update: { userId: user.id, p256dh: sub.keys.p256dh, auth: sub.keys.auth },
  });
  return NextResponse.json({ ok: true });
}

/** Turn reminders off for this device (unsubscribe). */
export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user || !prisma) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { endpoint?: string } | null;
  if (body?.endpoint) {
    await prisma.pushSubscription.deleteMany({
      where: { endpoint: body.endpoint, userId: user.id },
    });
  }
  return NextResponse.json({ ok: true });
}
