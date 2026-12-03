import { describe, expect, it, vi, beforeEach } from "vitest";
import { POST } from "./route";
import { hashResetToken, newResetToken } from "@/lib/passwordReset";
import { verifyPassword } from "@/lib/auth";

const mocks = vi.hoisted(() => ({
  resetFindUnique: vi.fn(),
  resetDelete: vi.fn(),
  userUpdate: vi.fn(),
  sessionDeleteMany: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    passwordReset: {
      findUnique: mocks.resetFindUnique,
      delete: mocks.resetDelete,
    },
    user: { update: mocks.userUpdate },
    session: { deleteMany: mocks.sessionDeleteMany },
    $transaction: mocks.transaction,
  },
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ set: vi.fn(), get: vi.fn(), delete: vi.fn() })),
}));

function post(body: unknown) {
  return POST(
    new Request("https://example.com/api/auth/reset-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

describe("POST /api/auth/reset-password", () => {
  let token: string;

  beforeEach(() => {
    vi.clearAllMocks();
    token = newResetToken().token;
    mocks.resetFindUnique.mockResolvedValue({
      id: "reset-1",
      userId: "user-1",
      tokenHash: hashResetToken(token),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      createdAt: new Date(),
    });
    mocks.resetDelete.mockResolvedValue({});
    mocks.userUpdate.mockResolvedValue({});
    mocks.sessionDeleteMany.mockResolvedValue({ count: 2 });
    mocks.transaction.mockImplementation(async (ops: unknown[]) => {
      for (const op of ops) await op;
      return [];
    });
  });

  it("a valid link sets the new password and ends every session", async () => {
    const res = await post({ token, password: "correct horse battery staple" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const updated = mocks.userUpdate.mock.calls[0][0] as {
      where: { id: string };
      data: { passwordHash: string };
    };
    expect(updated.where).toEqual({ id: "user-1" });
    expect(await verifyPassword("correct horse battery staple", updated.data.passwordHash)).toBe(
      true,
    );
    expect(mocks.sessionDeleteMany).toHaveBeenCalledWith({ where: { userId: "user-1" } });
    expect(mocks.resetDelete).toHaveBeenCalledWith({ where: { id: "reset-1" } });
  });

  it("an unknown link is a plain 400", async () => {
    mocks.resetFindUnique.mockResolvedValue(null);
    const res = await post({ token, password: "correct horse battery staple" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("not valid or has expired");
    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });

  it("an expired link is a plain 400 and is deleted", async () => {
    mocks.resetFindUnique.mockResolvedValue({
      id: "reset-1",
      userId: "user-1",
      tokenHash: hashResetToken(token),
      expiresAt: new Date(Date.now() - 1000),
      createdAt: new Date(),
    });
    const res = await post({ token, password: "correct horse battery staple" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("not valid or has expired");
    expect(mocks.resetDelete).toHaveBeenCalledWith({ where: { id: "reset-1" } });
    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });

  it("refuses a common password", async () => {
    const res = await post({ token, password: "passwordpassword" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("too common");
    expect(mocks.resetFindUnique).not.toHaveBeenCalled();
  });

  it("refuses a short password", async () => {
    const res = await post({ token, password: "short" });
    expect(res.status).toBe(400);
    expect(mocks.resetFindUnique).not.toHaveBeenCalled();
  });
});
