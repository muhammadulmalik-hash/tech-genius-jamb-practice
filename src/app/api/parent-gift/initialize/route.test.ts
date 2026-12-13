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
vi.mock("@/lib/auth", () => ({ isValidEmail: () => true }));
vi.mock("@/lib/parentLink", () => ({
  resolveParentGiftBeneficiary: vi.fn().mockResolvedValue({
    userId: "student-1",
    studentEmail: "student@example.com",
    studentFirstName: "Student",
  }),
}));
vi.mock("@/lib/paystack", () => ({
  createPaystackClient: () => ({ initializePayment: mocks.initializePayment }),
  generatePaymentReference: () => "ref-gift-test",
  getPaystackSecretKey: () => "sk_test",
}));
vi.mock("@/lib/rateLimit", () => ({
  clientIp: () => "127.0.0.1",
  isBlocked: vi.fn().mockResolvedValue({ blocked: false, retryAfterSeconds: 0 }),
  recordHit: vi.fn().mockResolvedValue(undefined),
  retryAfterMessage: () => "",
}));
vi.mock("@/lib/seo", () => ({ SITE_URL: "https://example.com" }));

function request(body: unknown) {
  return new Request("https://example.com/api/parent-gift/initialize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/parent-gift/initialize — plan selection", () => {
  it("rejects an unknown plan instead of silently charging Monthly", async () => {
    mocks.paymentCreate.mockClear();
    const res = await POST(request({ token: "tok", plan: "weekly" }));
    expect(res.status).toBe(400);
    expect(mocks.paymentCreate).not.toHaveBeenCalled();
  });

  it("rejects a missing plan", async () => {
    mocks.paymentCreate.mockClear();
    const res = await POST(request({ token: "tok" }));
    expect(res.status).toBe(400);
    expect(mocks.paymentCreate).not.toHaveBeenCalled();
  });

  it("prices a valid Term pick at ₦3,000 for 90 days", async () => {
    mocks.paymentCreate.mockClear();
    const res = await POST(request({ token: "tok", plan: "term" }));
    expect(res.status).toBe(200);
    expect(mocks.paymentCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ amountKobo: 300000, plan: "term", durationDays: 90 }),
    });
  });
});
