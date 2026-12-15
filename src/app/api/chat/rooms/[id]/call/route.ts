import { NextResponse } from "next/server";

/** Group audio/video calls were removed on 2026-12-15 at
 * the owner's direction, replaced by voice notes in chat.
 * This endpoint refuses every call action so no client —
 * old cached app included — can start or join a call. */
const gone = () =>
  NextResponse.json(
    { error: "Calls are no longer available. Send a voice note instead." },
    { status: 410 },
  );
export const GET = gone;
export const POST = gone;
export const PATCH = gone;
export const DELETE = gone;
