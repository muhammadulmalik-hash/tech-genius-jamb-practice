import { describe, expect, it, vi, beforeEach } from "vitest";
import { POST } from "./route";
import { hashVerificationCode } from "@/lib/verification";

const mocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  tokenFindFirst: vi.fn(),
  tokenDelete: vi.fn(),
  tokenUpdate: vi.fn(),
  transaction: vi.fn(),
  createSession: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: mocks.userFindUnique, update: mocks.userUpdate },
    verificationToken: {
      findFirst: mocks.tokenFindFirst,
      delete: mocks.tokenDelete,
      update: mocks.tokenUpdate,
    },
    $transaction: mocks.transaction,
  },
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
    new Request("https://example.com/api/auth/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

const CODE = "482916";

describe("POST /api/auth/verify", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.userFindUnique.mockResolvedValue({
      id: "user-1",
      email: "aisha@example.com",
      emailVerified: false,
    });
    mocks.tokenFindFirst.mockResolvedValue({
      id: "tok-1",
      userId: "user-1",
      codeHash: hashVerificationCode(CODE),
      expiresAt: new Date(Date.now() + 20 * 60 * 1000),
      attempts: 0,
      createdAt: new Date(),
    });
    mocks.tokenDelete.mockResolvedValue({});
    mocks.tokenUpdate.mockResolvedValue({});
    mocks.userUpdate.mockResolvedValue({});
    mocks.transaction.mockImplementation(async (ops: unknown[]) => {
      for (const op of ops) await op;
      return [];
    });
    mocks.createSession.mockResolvedValue(undefined);
  });

  it("a correct code verifies the account and signs the student in", async () => {
    const res = await post({ email: "aisha@example.com", code: CODE });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { emailVerified: true },
    });
    expect(mocks.createSession).toHaveBeenCalledWith("user-1");
  });

  it("a wrong code is a plain 400 and counts the attempt", async () => {
    const res = await post({ email: "aisha@example.com", code: "000000" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("not correct");
    expect(mocks.tokenUpdate).toHaveBeenCalledWith({
      where: { id: "tok-1" },
      data: { attempts: 1 },
    });
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("the 5th wrong code kills the code", async () => {
    mocks.tokenFindFirst.mockResolvedValue({
      id: "tok-1",
      userId: "user-1",
      codeHash: hashVerificationCode(CODE),
      expiresAt: new Date(Date.now() + 20 * 60 * 1000),
      attempts: 4,
      createdAt: new Date(),
    });
    const res = await post({ email: "aisha@example.com", code: "000000" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("no longer works");
    expect(mocks.tokenDelete).toHaveBeenCalledWith({ where: { id: "tok-1" } });
  });

  it("an expired code is a plain 400", async () => {
    mocks.tokenFindFirst.mockResolvedValue({
      id: "tok-1",
      userId: "user-1",
      codeHash: hashVerificationCode(CODE),
      expiresAt: new Date(Date.now() - 1000),
      attempts: 0,
      createdAt: new Date(),
    });
    const res = await post({ email: "aisha@example.com", code: CODE });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("expired");
    expect(mocks.tokenDelete).toHaveBeenCalledWith({ where: { id: "tok-1" } });
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("an already-verified account cannot sign in with a code", async () => {
    // No live code exists for a verified account, so any code is
    // invalid — otherwise anyone knowing an email could sign in
    // as that account with any six digits.
    mocks.userFindUnique.mockResolvedValue({
      id: "user-1",
      email: "aisha@example.com",
      emailVerified: true,
    });
    mocks.tokenFindFirst.mockResolvedValue(null);
    const res = await post({ email: "aisha@example.com", code: CODE });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("not correct");
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("a malformed code is a plain 400", async () => {
    const res = await post({ email: "aisha@example.com", code: "12" });
    expect(res.status).toBe(400);
    expect(mocks.tokenFindFirst).not.toHaveBeenCalled();
  });
});
