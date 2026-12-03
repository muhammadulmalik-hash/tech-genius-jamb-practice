import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { createPaystackClient, getPaystackSecretKey } from "@/lib/paystack";
import { grantSubscriptionFromPayment } from "@/lib/subscription";
import {
  sendSubscriptionReceiptOnce,
  subscriptionStartsAt,
} from "@/lib/subscriptionReceipt";

function unavailable() {
  return NextResponse.json(
    { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
    { status: 503 },
  );
}

/**
 * Verify a payment after the student returns from Paystack and
 * grant the subscription when — and only when — Paystack confirms
 * a successful ₦3,000 Naira payment for this student. Idempotent:
 * verifying the same reference twice grants once.
 * Body: { reference }.
 */
export async function POST(request: Request) {
  if (!prisma) return unavailable();
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const secretKey = getPaystackSecretKey();
  if (!secretKey) {
    return NextResponse.json({ error: "Payments are not set up yet." }, { status: 503 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const reference = (body as { reference?: unknown }).reference;
  if (typeof reference !== "string" || !reference) {
    return NextResponse.json({ error: "Missing payment reference." }, { status: 400 });
  }
  let verified;
  try {
    verified = await createPaystackClient(secretKey).verifyPayment(reference);
  } catch {
    return NextResponse.json(
      { error: "Paystack could not verify the payment — try again." },
      { status: 502 },
    );
  }
  const result = await grantSubscriptionFromPayment(user.id, reference, verified);
  if (!result.granted) {
    return NextResponse.json({ error: result.reason }, { status: 402 });
  }
  // Fresh grant only: a repeat verification must not re-send. The
  // receipt is best-effort — the subscription is already granted,
  // so a failed email never fails this response.
  if (!result.alreadyGranted) {
    await sendSubscriptionReceiptOnce(prisma, {
      reference,
      studentName: user.name,
      studentEmail: user.email,
      amountKobo: verified.amountKobo,
      startsAt: subscriptionStartsAt(result.endsAt),
      endsAt: result.endsAt,
      date: verified.paidAt ?? new Date(),
    });
  }
  return NextResponse.json({
    ok: true,
    granted: true,
    alreadyGranted: result.alreadyGranted,
    endsAt: result.endsAt.toISOString(),
  });
}
