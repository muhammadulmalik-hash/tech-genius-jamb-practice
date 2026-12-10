import { describe, expect, it, vi, beforeEach } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  verifySigninCode: vi.fn(),
  createSession: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: mocks.userFindUnique },
  },
}));

vi.mock("@/lib/verification", () => ({
  verifySigninCode: mocks.verifySigninCode,
}));

vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  createSession: mocks.createSession,
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ set: vi.fn(), get: vi.fn(), delete: vi.fn() })),
}));

function post(body: unknown) {
  return POST(
    new Request("https://example.com/api/auth/signin/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

describe("POST /api/auth/signin/verify", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.userFindUnique.mockResolvedValue({
      id: "user-1",
      name: "Aisha Bello",
      email: "aisha@example.com",
    });
    mocks.verifySigninCode.mockResolvedValue({ ok: true, userId: "user-1" });
    mocks.createSession.mockResolvedValue(undefined);
  });

  it("a correct code opens the session", async () => {
    const res = await post({ email: "aisha@example.com", code: "123456" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      user: { id: "user-1", name: "Aisha Bello", email: "aisha@example.com" },
    });
    expect(mocks.verifySigninCode).toHaveBeenCalledWith("aisha@example.com", "123456");
    expect(mocks.createSession).toHaveBeenCalledWith("user-1");
  });

  it("a wrong code creates NO session", async () => {
    mocks.verifySigninCode.mockResolvedValue({ ok: false, reason: "invalid" });
    const res = await post({ email: "aisha@example.com", code: "000000" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("not correct");
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("an expired code fails closed with no session", async () => {
    mocks.verifySigninCode.mockResolvedValue({ ok: false, reason: "expired" });
    const res = await post({ email: "aisha@example.com", code: "123456" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("expired");
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("a locked code fails closed with no session", async () => {
    mocks.verifySigninCode.mockResolvedValue({ ok: false, reason: "locked" });
    const res = await post({ email: "aisha@example.com", code: "123456" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("no longer works");
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("a code that is not 6 digits is refused before any check", async () => {
    const res = await post({ email: "aisha@example.com", code: "123" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("6-digit code");
    expect(mocks.verifySigninCode).not.toHaveBeenCalled();
    expect(mocks.createSession).not.toHaveBeenCalled();
  });
});
