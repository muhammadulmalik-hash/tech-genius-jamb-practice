/**
 * Paystack payments — SERVER ONLY. Never import this module from a
 * browser page: it reads the secret key and verifies webhook
 * payloads. The secret key is never logged, never sent to the
 * browser, and never written in the repo — it lives only in
 * PAYSTACK_SECRET_KEY (Vercel).
 *
 * One product: a JAMB practice subscription plan (see ./pricing
 * for the ladder). Charged in Naira, always — Paystack only
 * accepts Naira on this integration. Amounts are kobo (₦1 = 100).
 *
 * Access is NEVER granted from the browser or from the checkout
 * redirect alone: the subscription is created only after the server
 * verifies the payment with Paystack (see ./subscription.ts).
 *
 * The HTTP calls go through an injectable fetch, so tests can pass
 * a fake and never touch the network.
 */

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const PAYSTACK_API = "https://api.paystack.co";
/** A hung Paystack call must fail, not hang checkout/verification. */
export const PAYSTACK_TIMEOUT_MS = 15_000;

/** A fetch with the same shape as the global one, so tests can fake it. */
export type PaystackFetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * The Paystack secret key from the environment, or undefined when it
 * is not set. Without it, payments cannot start and the API says so
 * plainly — the site still works for everything else.
 */
export function getPaystackSecretKey(env?: { PAYSTACK_SECRET_KEY?: string }): string | undefined {
  const key = (env ?? process.env).PAYSTACK_SECRET_KEY?.trim();
  return key ? key : undefined;
}

/**
 * A unique Paystack transaction reference: "TGJAMB-" + the time in
 * base 36 + 8 random hex characters. Every payment gets a fresh one,
 * so two payments never share a reference and the same payment is
 * never charged twice by mistake.
 */
export function generatePaymentReference(): string {
  const time = Date.now().toString(36);
  const random = randomBytes(4).toString("hex");
  return `TGJAMB-${time}-${random}`;
}

/**
 * The address Paystack returns the student to after checkout. The
 * payment reference is deliberately NOT in it: Paystack appends
 * `reference` itself when it redirects, so including it here makes
 * the address carry the reference twice — and the success page
 * then sees two values, verifies a doubled reference Paystack
 * does not recognise, and wrongly reports the payment as not
 * confirmed. `next` is the only thing we add.
 */
export function buildSubscribeSuccessUrl(siteUrl: string, next: string): string {
  return `${siteUrl}/subscribe/success?next=${encodeURIComponent(next)}`;
}

export type PaystackInitializeInput = {
  email: string;
  /** Amount in kobo for the chosen plan. */
  amountKobo: number;
  reference: string;
  callbackUrl: string;
  customerName: string;
};

export type PaystackVerifyResult = {
  /** True only when Paystack says the payment succeeded. */
  ok: boolean;
  /** Paystack's transaction status: "success", "failed", "abandoned", ... */
  status: string;
  /** What was actually paid, in kobo. */
  amountKobo: number;
  /** The currency Paystack charged in ("NGN", "" when unknown). */
  currency: string;
  email: string;
  reference: string;
  /** When Paystack says the money arrived, as a Date (null when unknown). */
  paidAt: Date | null;
};

export type PaystackClient = {
  initializePayment(input: PaystackInitializeInput): Promise<{ authorizationUrl: string; reference: string }>;
  verifyPayment(reference: string): Promise<PaystackVerifyResult>;
  verifyWebhookSignature(rawBody: string, signature: string | null): boolean;
};

/**
 * A Paystack client for one secret key. `fetchImpl` defaults to the
 * global fetch; tests pass a fake. The secret is sent only in the
 * Authorization header to api.paystack.co — never in a URL, a body,
 * or a log line.
 */
export function createPaystackClient(
  secretKey: string,
  fetchImpl: PaystackFetch = fetch,
): PaystackClient {
  const headers = {
    Authorization: `Bearer ${secretKey}`,
    "Content-Type": "application/json",
  };

  return {
    async initializePayment(input) {
      const res = await fetchImpl(`${PAYSTACK_API}/transaction/initialize`, {
        method: "POST",
        signal: AbortSignal.timeout(PAYSTACK_TIMEOUT_MS),
        headers,
        body: JSON.stringify({
          email: input.email,
          amount: input.amountKobo,
          currency: "NGN",
          reference: input.reference,
          callback_url: input.callbackUrl,
          metadata: {
            customer_name: input.customerName,
            product: "tech-genius-jamb-practice-subscription",
          },
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        status?: unknown;
        data?: { authorization_url?: unknown; reference?: unknown };
      };
      if (!res.ok || !data.status || typeof data.data?.authorization_url !== "string") {
        throw new Error("Paystack could not start the payment.");
      }
      return {
        authorizationUrl: data.data.authorization_url,
        reference:
          typeof data.data.reference === "string" ? data.data.reference : input.reference,
      };
    },

    async verifyPayment(reference) {
      const res = await fetchImpl(
        `${PAYSTACK_API}/transaction/verify/${encodeURIComponent(reference)}`,
        { method: "GET", headers, signal: AbortSignal.timeout(PAYSTACK_TIMEOUT_MS) },
      );
      const data = (await res.json().catch(() => ({}))) as {
        data?: {
          status?: unknown;
          amount?: unknown;
          currency?: unknown;
          email?: unknown;
          reference?: unknown;
          paid_at?: unknown;
        };
      };
      if (!res.ok || !data.data) {
        throw new Error("Paystack could not verify the payment.");
      }
      const d = data.data;
      const paidAtRaw = typeof d.paid_at === "string" ? new Date(d.paid_at) : null;
      return {
        ok: d.status === "success",
        status: typeof d.status === "string" ? d.status : "",
        amountKobo: typeof d.amount === "number" ? d.amount : 0,
        currency: typeof d.currency === "string" ? d.currency.toUpperCase() : "",
        email: typeof d.email === "string" ? d.email : "",
        reference: typeof d.reference === "string" ? d.reference : reference,
        paidAt: paidAtRaw && !Number.isNaN(paidAtRaw.getTime()) ? paidAtRaw : null,
      };
    },

    verifyWebhookSignature(rawBody, signature) {
      if (!signature) return false;
      // Paystack signs the raw request body with HMAC-SHA512 and the
      // secret key, and sends the hex digest as x-paystack-signature.
      const expected = createHmac("sha512", secretKey).update(rawBody).digest("hex");
      const a = Buffer.from(expected, "utf8");
      const b = Buffer.from(signature, "utf8");
      if (a.length !== b.length) return false;
      return timingSafeEqual(a, b);
    },
  };
}
