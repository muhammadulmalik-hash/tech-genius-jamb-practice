import { describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  paymentCreate: vi.fn().mockResolvedValue({}),
  paymentUpdateMany: vi.fn().mockResolvedValue({ count: 1 }),
  initializePayment: vi.fn().mockResolvedValue({ authorizationUrl: "https://paystack.example/checkout" }),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { payment: { create: mocks.paymentCreate, updateMany: mocks.paymentUpdateMany } },
}));
vi.mock("@/lib/auth", () => ({
  getCurrentUser: vi.fn().mockResolvedValue({ id: "user-1", email: "student@example.com", name: "Student" }),
}));
vi.mock("@/lib/paystack", () => ({
  createPaystackClient: () => ({ initializePayment: mocks.initializePayment }),
  buildSubscribeSuccessUrl: () => "https://example.com/subscribe/success",
  generatePaymentReference: () => "ref-test",
  getPaystackSecretKey: () => "sk_test",
}));
vi.mock("@/lib/seo", () => ({ SITE_URL: "https://example.com" }));

function request(body: unknown) {
  return new Request("https://example.com/api/subscribe/initialize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("POST /api/subscribe/initialize — plan selection", () => {
  it("rejects an unknown plan instead of silently charging Monthly", async () => {
    mocks.paymentCreate.mockClear();
    const res = await POST(request({ plan: "weekly" }));
    expect(res.status).toBe(400);
    expect(mocks.paymentCreate).not.toHaveBeenCalled();
  });

  it("rejects a missing plan", async () => {
    mocks.paymentCreate.mockClear();
    const res = await POST(request({ next: "/mock" }));
    expect(res.status).toBe(400);
    expect(mocks.paymentCreate).not.toHaveBeenCalled();
  });

  it("marks the payment failed when Paystack cannot start checkout", async () => {
    mocks.initializePayment.mockRejectedValueOnce(new Error("down"));
    const res = await POST(request({ plan: "week" }));
    expect(res.status).toBe(502);
    expect(mocks.paymentUpdateMany).toHaveBeenCalledWith({
      where: { reference: "ref-test", status: "initialized" },
      data: { status: "failed" },
    });
  });

  it("prices a valid Starter Week pick at ₦500 for 7 days", async () => {
    mocks.paymentCreate.mockClear();
    const res = await POST(request({ plan: "week" }));
    expect(res.status).toBe(200);
    expect(mocks.paymentCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ amountKobo: 50000, plan: "week", durationDays: 7 }),
    });
  });
});
