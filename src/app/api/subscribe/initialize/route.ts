import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { createPaystackClient, generatePaymentReference, getPaystackSecretKey } from "@/lib/paystack";
import { formatNaira, getMonthlyPriceKobo, getMonthlyPriceNgn } from "@/lib/pricing";
import { isSafeReturnPath } from "@/lib/returnPath";
import { SITE_URL } from "@/lib/seo";

function unavailable() {
  return NextResponse.json(
    { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
    { status: 503 },
  );
}

function paymentsUnavailable() {
  return NextResponse.json(
    { error: "Payments are not set up yet — try again later." },
    { status: 503 },
  );
}

/**
 * Start a monthly subscription payment: ₦3,000/month, charged in
 * Naira through Paystack. A Payment row is created first (status
 * "initialized", no access yet), then Paystack is asked for the
 * checkout link. Access is granted only later, after the server
 * verifies the payment — never from this step.
 *
 * The optional `next` in the body is where the student goes back
 * to after paying — a test page (/mock or /practice), so a student
 * who hit the paywall mid-test returns to that exact test. Any
 * other value is ignored and the student returns to /mock.
 */
export async function POST(request: Request) {
  if (!prisma) return unavailable();
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const secretKey = getPaystackSecretKey();
  if (!secretKey) return paymentsUnavailable();

  let next = "/mock";
  try {
    const body = (await request.json()) as { next?: unknown };
    if (isSafeReturnPath(body?.next)) next = body.next;
  } catch {
    // No body, or not JSON — the default return is /mock.
  }

  const reference = generatePaymentReference();
  const amountKobo = getMonthlyPriceKobo();
  await prisma.payment.create({
    data: {
      userId: user.id,
      reference,
      amountKobo,
      currency: "NGN",
      status: "initialized",
    },
  });
  let authorizationUrl: string;
  try {
    const client = createPaystackClient(secretKey);
    ({ authorizationUrl } = await client.initializePayment({
      email: user.email,
      amountKobo,
      reference,
      callbackUrl: `${SITE_URL}/subscribe/success?reference=${encodeURIComponent(reference)}&next=${encodeURIComponent(next)}`,
      customerName: user.name,
    }));
  } catch {
    return NextResponse.json(
      { error: "Paystack could not start the payment — try again." },
      { status: 502 },
    );
  }
  return NextResponse.json({
    ok: true,
    authorizationUrl,
    reference,
    amountNgn: getMonthlyPriceNgn(),
    amountDisplay: `${formatNaira(getMonthlyPriceNgn())} per month`,
  });
}
