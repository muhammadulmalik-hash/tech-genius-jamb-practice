import { prisma } from "@/lib/prisma";
import {
  benefitOptOutSecret,
  markResendContactUnsubscribed,
  recordBenefitOptOut,
  verifyBenefitOptOutToken,
  type BenefitEmailStore,
} from "@/lib/benefitEmail";

export const dynamic = "force-dynamic";

/**
 * Permanent opt-out from benefit emails. Reached two ways, both
 * carrying the signed token from the email's unsubscribe link:
 * - the confirm button on /unsubscribe (a plain form POST, so
 *   mail-scanner prefetching of the link alone opts nobody out);
 * - the mail client's one-click unsubscribe (List-Unsubscribe
 *   header, RFC 8058), which POSTs here directly.
 * The opt-out is recorded in BenefitEmailState and mirrored to
 * Resend best-effort so broadcasts stop too. Transactional mail
 * (verification codes, receipts) is unaffected.
 */

function confirmationPage(title: string, message: string, status: number) {
  return new Response(
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} — Tech Genius JAMB Practice</title></head><body style="margin:0;padding:24px 12px;background:#e8f2fb;font-family:Arial,Helvetica,sans-serif;color:#12324a;"><div style="max-width:520px;margin:40px auto;background:#ffffff;border-radius:20px;padding:32px 36px;box-shadow:0 10px 30px rgba(2,64,120,0.18);"><h1 style="margin:0 0 14px 0;font-size:24px;color:#075985;">${title}</h1><p style="margin:0;font-size:16px;line-height:1.65;">${message}</p><p style="margin:20px 0 0 0;"><a href="https://techgeniusjambpractice.com" style="color:#0284c7;font-weight:bold;">techgeniusjambpractice.com</a></p></div></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

export async function POST(req: Request) {
  const url = new URL(req.url);
  let userId = url.searchParams.get("u") ?? "";
  let token = url.searchParams.get("t") ?? "";
  if (!userId || !token) {
    // One-click posts carry no query string in some clients;
    // accept form fields as well.
    try {
      const form = await req.formData();
      userId = String(form.get("u") ?? userId);
      token = String(form.get("t") ?? token);
    } catch {
      // No form body — fall through to the invalid-link page.
    }
  }

  if (!verifyBenefitOptOutToken(userId, token, benefitOptOutSecret())) {
    return confirmationPage(
      "This link is not valid",
      "The unsubscribe link could not be verified. Please use the link in the most recent benefit email, or write to us at techgenius872@gmail.com and we will stop the emails for you.",
      400,
    );
  }

  if (prisma) {
    await recordBenefitOptOut(
      prisma as unknown as Pick<BenefitEmailStore, "benefitEmailState">,
      userId,
    );
    // Mirror to Resend best-effort; never blocks the opt-out.
    const user = await prisma.user
      .findUnique({ where: { id: userId }, select: { email: true } })
      .catch(() => null);
    if (user?.email) {
      await markResendContactUnsubscribed(user.email).catch(() => false);
    }
  }

  return confirmationPage(
    "You are unsubscribed",
    "Benefit emails from Tech Genius JAMB Practice will stop. Your account stays exactly as it is, and important account emails (like verification codes and receipts) will still reach you.",
    200,
  );
}
