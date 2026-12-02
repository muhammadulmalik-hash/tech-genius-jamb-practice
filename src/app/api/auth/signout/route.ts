import { NextResponse } from "next/server";
import { destroySession } from "@/lib/auth";

/** Sign out: delete the session row and clear its cookie. */
export async function POST() {
  await destroySession();
  return NextResponse.json({ ok: true });
}
