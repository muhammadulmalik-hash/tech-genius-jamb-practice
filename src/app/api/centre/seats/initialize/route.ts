import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { createPaystackClient, generatePaymentReference, getPaystackSecretKey } from "@/lib/paystack";
import { CENTRE_SEAT_DAYS, CENTRE_SEAT_MIN_STUDENTS, CENTRE_SEAT_PRICE_NGN } from "@/lib/pricing";
import { SITE_URL } from "@/lib/seo";

/**
 * Buy centre seats by quantity: ₦2,500 per student for 3 months,
 * minimum 10. Owner only; the server prices quantity × seat
 * price — the browser never sends an amount. Seats are created
 * only after Paystack verification (success page / webhook);
 * students consume them on joining.
 */
export async function POST(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Account storage is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const secretKey = getPaystackSecretKey();
  if (!secretKey) return NextResponse.json({ error: "Payments are not set up yet — try again later." }, { status: 503 });
  let body: { centreId?: unknown; quantity?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  const centreId = typeof body.centreId === "string" ? body.centreId : "";
  const quantity = typeof body.quantity === "number" ? Math.floor(body.quantity) : NaN;
  if (!centreId) return NextResponse.json({ error: "Missing centre." }, { status: 400 });
  if (!Number.isFinite(quantity) || quantity < CENTRE_SEAT_MIN_STUDENTS || quantity > 500) {
    return NextResponse.json(
      { error: `Choose between ${CENTRE_SEAT_MIN_STUDENTS} and 500 seats.` },
      { status: 400 },
    );
  }
  const centre = await prisma.centre.findFirst({
    where: { id: centreId, ownerId: user.id },
    select: { id: true, name: true },
  });
  if (!centre) return NextResponse.json({ error: "That centre is not yours." }, { status: 403 });
  const reference = generatePaymentReference();
  const amountKobo = quantity * CENTRE_SEAT_PRICE_NGN * 100;
  await prisma.payment.create({
    data: {
      userId: user.id,
      reference,
      amountKobo,
      plan: "centre-seat",
      durationDays: CENTRE_SEAT_DAYS,
      quantity,
      centreId: centre.id,
      currency: "NGN",
      status: "initialized",
    },
  });
  try {
    const { authorizationUrl } = await createPaystackClient(secretKey).initializePayment({
      email: user.email,
      amountKobo,
      reference,
      callbackUrl: `${SITE_URL}/centre/seats/success`,
      customerName: user.name,
    });
    return NextResponse.json({ ok: true, authorizationUrl, reference, quantity, amountNgn: quantity * CENTRE_SEAT_PRICE_NGN });
  } catch {
    return NextResponse.json({ error: "Paystack could not start the payment — try again." }, { status: 502 });
  }
}
