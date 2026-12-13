import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import {
  buildSubscribeSuccessUrl,
  createPaystackClient,
  generatePaymentReference,
  getPaystackSecretKey,
} from "./paystack";

function fakeFetch(responses: Record<string, { ok: boolean; body: unknown }>) {
  return async (url: string) => {
    const key = Object.keys(responses).find((k) => url.includes(k));
    const found = key ? responses[key] : { ok: false, body: {} };
    return {
      ok: found.ok,
      json: async () => found.body,
    } as Response;
  };
}

describe("getPaystackSecretKey", () => {
  it("returns the key when set and undefined when missing", () => {
    expect(getPaystackSecretKey({ PAYSTACK_SECRET_KEY: "sk_live_x" })).toBe("sk_live_x");
    expect(getPaystackSecretKey({})).toBeUndefined();
    expect(getPaystackSecretKey({ PAYSTACK_SECRET_KEY: "  " })).toBeUndefined();
  });
});

describe("generatePaymentReference", () => {
  it("is unique and prefixed TGJAMB-", () => {
    const a = generatePaymentReference();
    const b = generatePaymentReference();
    expect(a).toMatch(/^TGJAMB-[0-9a-z]+-[0-9a-f]{8}$/);
    expect(a).not.toBe(b);
  });
});

describe("buildSubscribeSuccessUrl", () => {
  it("carries next but never the reference — Paystack appends that itself", () => {
    const url = buildSubscribeSuccessUrl("https://techgeniusjambpractice.com", "/practice");
    expect(url).toBe(
      "https://techgeniusjambpractice.com/subscribe/success?next=%2Fpractice",
    );
    expect(url).not.toContain("reference");
  });
});

describe("createPaystackClient", () => {
  it("initializes a ₦3,000 Naira payment and returns the checkout URL", async () => {
    const client = createPaystackClient(
      "sk_live_test",
      fakeFetch({
        "/transaction/initialize": {
          ok: true,
          body: { status: true, data: { authorization_url: "https://checkout.paystack.com/abc", reference: "TGJAMB-1-aaaa" } },
        },
      }),
    );
    const out = await client.initializePayment({
      email: "aisha@example.com",
      amountKobo: 300000,
      reference: "TGJAMB-1-aaaa",
      callbackUrl: "https://example.com/subscribe/success?reference=TGJAMB-1-aaaa",
      customerName: "Aisha Bello",
    });
    expect(out.authorizationUrl).toBe("https://checkout.paystack.com/abc");
    expect(out.reference).toBe("TGJAMB-1-aaaa");
  });

  it("refuses to initialize when Paystack fails", async () => {
    const client = createPaystackClient(
      "sk_live_test",
      fakeFetch({ "/transaction/initialize": { ok: false, body: {} } }),
    );
    await expect(
      client.initializePayment({
        email: "aisha@example.com",
        amountKobo: 300000,
        reference: "TGJAMB-1-aaaa",
        callbackUrl: "https://example.com/",
        customerName: "Aisha Bello",
      }),
    ).rejects.toThrow("could not start");
  });

  it("verifies a successful payment with amount, currency and paid date", async () => {
    const client = createPaystackClient(
      "sk_live_test",
      fakeFetch({
        "/transaction/verify/": {
          ok: true,
          body: {
            data: {
              status: "success",
              amount: 300000,
              currency: "NGN",
              email: "aisha@example.com",
              reference: "TGJAMB-1-aaaa",
              paid_at: "2026-12-02T10:00:00.000Z",
            },
          },
        },
      }),
    );
    const out = await client.verifyPayment("TGJAMB-1-aaaa");
    expect(out.ok).toBe(true);
    expect(out.amountKobo).toBe(300000);
    expect(out.currency).toBe("NGN");
    expect(out.paidAt?.toISOString()).toBe("2026-12-02T10:00:00.000Z");
  });

  it("reports a failed payment as not ok, and a wrong amount as-is", async () => {
    const client = createPaystackClient(
      "sk_live_test",
      fakeFetch({
        "/transaction/verify/": {
          ok: true,
          body: {
            data: {
              status: "failed",
              amount: 100000,
              currency: "NGN",
              email: "aisha@example.com",
              reference: "TGJAMB-1-aaaa",
              paid_at: null,
            },
          },
        },
      }),
    );
    const out = await client.verifyPayment("TGJAMB-1-aaaa");
    expect(out.ok).toBe(false);
    expect(out.status).toBe("failed");
    expect(out.amountKobo).toBe(100000);
    expect(out.paidAt).toBeNull();
  });

  it("passes an abort timeout so a hung Paystack call fails instead of hanging", async () => {
    const seen: RequestInit[] = [];
    const client = createPaystackClient("sk_live_test", async (_url, init) => {
      seen.push(init);
      return { ok: true, json: async () => ({ status: true, data: { authorization_url: "https://checkout.paystack.com/abc", reference: "r" } }) } as Response;
    });
    await client.initializePayment({ email: "a@example.com", amountKobo: 50000, reference: "r", callbackUrl: "https://example.com/", customerName: "A" });
    expect(seen[0].signal).toBeInstanceOf(AbortSignal);
  });

  it("verifies webhook signatures and rejects wrong ones", () => {
    const secret = "sk_live_test";
    const client = createPaystackClient(secret);
    const body = JSON.stringify({ event: "charge.success" });
    const good = createHmac("sha512", secret).update(body).digest("hex");
    expect(client.verifyWebhookSignature(body, good)).toBe(true);
    expect(client.verifyWebhookSignature(body, "0".repeat(128))).toBe(false);
    expect(client.verifyWebhookSignature(body, null)).toBe(false);
    expect(client.verifyWebhookSignature("tampered", good)).toBe(false);
  });
});
