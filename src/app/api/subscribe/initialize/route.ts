import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { createPaystackClient, buildSubscribeSuccessUrl, generatePaymentReference, getPaystackSecretKey } from "@/lib/paystack";
import { planById, planLabel } from "@/lib/pricing";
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
 * Start a subscription payment for the chosen pricing-ladder
 * plan, charged in Naira through Paystack. The browser sends only
 * the plan id; the server prices it. A Payment row is created
 * first (status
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
  let planId: unknown;
  try {
    const body = (await request.json()) as { next?: unknown; plan?: unknown };
    if (isSafeReturnPath(body?.next)) next = body.next;
    planId = body?.plan;
  } catch {
    // No body, or not JSON — defaults below.
  }
  const plan = planById(planId);
  // Never silently substitute a plan: a damaged/missing plan id
  // must stop here, not charge Monthly for a Starter Week pick.
  if (!plan) {
    return NextResponse.json({ error: "Choose a valid plan." }, { status: 400 });
  }

  const reference = generatePaymentReference();
  const amountKobo = plan.priceNgn * 100;
  await prisma.payment.create({
    data: {
      userId: user.id,
      reference,
      amountKobo,
      plan: plan.id,
      durationDays: plan.days,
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
      callbackUrl: buildSubscribeSuccessUrl(SITE_URL, next),
      customerName: user.name,
    }));
  } catch {
    // No checkout was created: mark the row failed instead of
    // leaving it "initialized" forever. Best-effort, and grant
    // still works if Paystack had in fact taken the payment.
    await prisma.payment
      .updateMany({ where: { reference, status: "initialized" }, data: { status: "failed" } })
      .catch(() => undefined);
    return NextResponse.json(
      { error: "Paystack could not start the payment — try again." },
      { status: 502 },
    );
  }
  return NextResponse.json({
    ok: true,
    authorizationUrl,
    reference,
    amountNgn: plan.priceNgn,
    amountDisplay: planLabel(plan),
    plan: plan.id,
    durationDays: plan.days,
  });
}
