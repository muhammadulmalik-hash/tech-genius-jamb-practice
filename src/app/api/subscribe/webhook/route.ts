import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createPaystackClient, getPaystackSecretKey } from "@/lib/paystack";
import { grantSubscriptionFromPayment } from "@/lib/subscription";
import {
  sendSubscriptionReceiptOnce,
  subscriptionStartsAt,
} from "@/lib/subscriptionReceipt";

/**
 * Paystack webhook: charge.success grants the subscription, exactly
 * like the callback verification does. The signature is checked
 * first (HMAC-SHA512 of the raw body); an unsigned or wrongly
 * signed request is refused. The payment is then re-verified with
 * Paystack before granting — the webhook body alone never grants.
 * Always answers 200 for a well-signed event, even when the grant
 * does not apply, so Paystack stops retrying.
 */
export async function POST(request: Request) {
  const secretKey = getPaystackSecretKey();
  if (!secretKey || !prisma) return NextResponse.json({ ok: false }, { status: 503 });
  const rawBody = await request.text();
  const signature = request.headers.get("x-paystack-signature");
  const client = createPaystackClient(secretKey);
  if (!client.verifyWebhookSignature(rawBody, signature)) {
    return NextResponse.json({ error: "Bad signature." }, { status: 401 });
  }
  let event: unknown;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const data = event as { event?: unknown; data?: { reference?: unknown } };
  if (data.event !== "charge.success") return NextResponse.json({ ok: true });
  const reference = data.data?.reference;
  if (typeof reference !== "string" || !reference) return NextResponse.json({ ok: true });
  const payment = await prisma.payment.findUnique({ where: { reference } });
  if (!payment) return NextResponse.json({ ok: true });
  try {
    const verified = await client.verifyPayment(reference);
    const result = await grantSubscriptionFromPayment(payment.userId, reference, verified);
    // Fresh grant only: a repeat webhook must not re-send. The
    // receipt is best-effort and never changes the 200 response.
    if (result.granted && !result.alreadyGranted) {
      try {
        const student = await prisma.user.findUnique({
          where: { id: payment.userId },
          select: { name: true, email: true },
        });
        if (student) {
          await sendSubscriptionReceiptOnce(prisma, {
            reference,
            studentName: student.name,
            studentEmail: student.email,
            amountKobo: verified.amountKobo,
            startsAt: subscriptionStartsAt(result.endsAt),
            endsAt: result.endsAt,
            date: verified.paidAt ?? new Date(),
          });
        }
      } catch (err) {
        console.error("subscription receipt: could not send receipt", err);
      }
    }
  } catch {
    // Verification failed this time — Paystack will retry the
    // webhook, and the callback verification is the other path in.
    return NextResponse.json({ ok: false }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
