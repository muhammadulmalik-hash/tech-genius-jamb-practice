import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ create: vi.fn(), beneficiary: vi.fn(), initialize: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { payment: { create: mocks.create } } }));
vi.mock("@/lib/parentLink", () => ({ resolveParentGiftBeneficiary: mocks.beneficiary }));
vi.mock("@/lib/paystack", () => ({ getPaystackSecretKey: () => "sk_test", generatePaymentReference: () => "TGJAMB-test", createPaystackClient: () => ({ initializePayment: mocks.initialize }) }));
vi.mock("@/lib/rateLimit", () => ({ clientIp: () => "1.2.3.4", isBlocked: async () => ({ blocked: false, retryAfterSeconds: 0 }), recordHit: async () => ({ blocked: false, retryAfterSeconds: 0 }), retryAfterMessage: () => "" }));
import { POST } from "./route";
const req = (body: unknown) => new Request("https://x/api", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
beforeEach(() => { vi.clearAllMocks(); mocks.create.mockResolvedValue({}); mocks.initialize.mockResolvedValue({ authorizationUrl: "https://checkout.paystack.com/x" }); mocks.beneficiary.mockResolvedValue({ userId: "student-1", studentFirstName: "Ada", studentName: "Ada O", studentEmail: "ada@example.com" }); });
describe("parent gift initialize", () => {
  it("guest, token-scoped to student, server ₦3,000 despite browser amount", async () => {
    const res = await POST(req({ token: "a".repeat(64), email: "Parent@Example.com", amountKobo: 100, userId: "attacker" }));
    expect(res.status).toBe(200);
    expect(mocks.create).toHaveBeenCalledWith({ data: expect.objectContaining({ userId: "student-1", amountKobo: 300000, currency: "NGN" }) });
    expect(mocks.initialize).toHaveBeenCalledWith(expect.objectContaining({ email: "parent@example.com", amountKobo: 300000, callbackUrl: expect.stringContaining(`/parent/${"a".repeat(64)}/gift/success`) }));
  });
  it("unknown token creates no payment", async () => {
    mocks.beneficiary.mockResolvedValue(null);
    const res = await POST(req({ token: "b".repeat(64), email: "p@example.com" }));
    expect(res.status).toBe(404); expect(mocks.create).not.toHaveBeenCalled();
  });
  it("no email: straight checkout using student email server-side", async () => {
    const res = await POST(req({ token: "a".repeat(64) }));
    expect(res.status).toBe(200);
    expect(mocks.initialize).toHaveBeenCalledWith(expect.objectContaining({ email: "ada@example.com", amountKobo: 300000 }));
  });
  it("bad payer email refused", async () => {
    const res = await POST(req({ token: "a".repeat(64), email: "nope" }));
    expect(res.status).toBe(400); expect(mocks.create).not.toHaveBeenCalled();
  });
});
