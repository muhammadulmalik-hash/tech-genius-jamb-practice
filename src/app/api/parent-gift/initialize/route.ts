import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isValidEmail } from "@/lib/auth";
import { resolveParentGiftBeneficiary } from "@/lib/parentLink";
import { createPaystackClient, generatePaymentReference, getPaystackSecretKey } from "@/lib/paystack";
import { planById } from "@/lib/pricing";
import { clientIp, isBlocked, recordHit, retryAfterMessage, type RateLimitRule } from "@/lib/rateLimit";
import { SITE_URL } from "@/lib/seo";
const RULE: RateLimitRule = { max: 10, windowMs: 60*60*1000, blockMs: 60*60*1000 };
/** Guest gift checkout: no account. The parent token alone scopes
 * the payment to its student; amount is server pricing for the chosen plan,
 * never anything the browser sends. Grant happens only after
 * Paystack verification (success page / webhook). */
export async function POST(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Account storage is not set up yet." }, { status: 503 });
  const secretKey = getPaystackSecretKey();
  if (!secretKey) return NextResponse.json({ error: "Payments are not set up yet — try again later." }, { status: 503 });
  let body: { token?: unknown; email?: unknown; name?: unknown; plan?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  const token = typeof body.token === "string" ? body.token : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
  if (email && !isValidEmail(email)) return NextResponse.json({ error: "Enter a valid email for the receipt." }, { status: 400 });
  const key = `parent-gift:ip:${clientIp(request)}`;
  const block = await isBlocked(key);
  if (block.blocked) return NextResponse.json({ error: `Too many payment attempts. ${retryAfterMessage(block.retryAfterSeconds)}` }, { status: 429 });
  await recordHit(key, RULE);
  const beneficiary = await resolveParentGiftBeneficiary(token);
  if (!beneficiary) return NextResponse.json({ error: "This progress link is not available." }, { status: 404 });
  const plan = planById(body.plan);
  // Never silently substitute a plan (see subscribe initialize).
  if (!plan) return NextResponse.json({ error: "Choose a valid plan." }, { status: 400 });
  const reference = generatePaymentReference();
  const amountKobo = plan.priceNgn * 100;
  await prisma.payment.create({ data: { userId: beneficiary.userId, reference, amountKobo, plan: plan.id, durationDays: plan.days, currency: "NGN", status: "initialized" } });
  try {
    const { authorizationUrl } = await createPaystackClient(secretKey).initializePayment({
      email: email || beneficiary.studentEmail, amountKobo, reference,
      callbackUrl: `${SITE_URL}/parent/${token}/gift/success`,
      customerName: name || `Parent of ${beneficiary.studentFirstName}`,
    });
    return NextResponse.json({ ok: true, authorizationUrl, reference });
  } catch {
    await prisma.payment.updateMany({ where: { reference, status: "initialized" }, data: { status: "failed" } }).catch(() => undefined);
    return NextResponse.json({ error: "Paystack could not start the payment — try again." }, { status: 502 });
  }
}
