import { describe, expect, it, vi } from "vitest";
import {
  hashPassword,
  hashSessionToken,
  isValidEmail,
  MIN_PASSWORD_LENGTH,
  newSessionToken,
  normaliseEmail,
  verifyPassword,
} from "./auth";

vi.mock("./prisma", () => {
  const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
  const create = vi.fn().mockResolvedValue({});
  const $transaction = vi.fn(async (ops: unknown[]) => {
    // Run the queued operations in order, as a transaction would.
    for (const op of ops) await op;
    return [];
  });
  return {
    prisma: { session: { deleteMany, create }, $transaction },
  };
});

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ set: vi.fn(), get: vi.fn(), delete: vi.fn() })),
}));

describe("passwords", () => {
  it("requires at least 12 characters", () => {
    expect(MIN_PASSWORD_LENGTH).toBe(12);
  });

  it("hashes and verifies, and rejects a wrong password", async () => {
    const hash = await hashPassword("correct horse battery staple");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("correct horse battery staple", hash)).toBe(true);
    expect(await verifyPassword("wrong password here", hash)).toBe(false);
  });

  it("salts: the same password hashes differently twice", async () => {
    const a = await hashPassword("same password 123");
    const b = await hashPassword("same password 123");
    expect(a).not.toBe(b);
    expect(await verifyPassword("same password 123", a)).toBe(true);
    expect(await verifyPassword("same password 123", b)).toBe(true);
  });

  it("rejects a malformed stored hash", async () => {
    expect(await verifyPassword("whatever password", "not-a-hash")).toBe(false);
    expect(await verifyPassword("whatever password", "")).toBe(false);
  });
});

describe("emails", () => {
  it("validates shape and normalises case and spaces", () => {
    expect(isValidEmail("aisha@example.com")).toBe(true);
    expect(isValidEmail("not-an-email")).toBe(false);
    expect(isValidEmail("a@b")).toBe(false);
    expect(normaliseEmail("  Aisha@Example.COM ")).toBe("aisha@example.com");
  });
});

describe("session tokens", () => {
  it("produces a token whose hash is stable and unique per token", () => {
    const a = newSessionToken();
    const b = newSessionToken();
    expect(a.token).not.toBe(b.token);
    expect(hashSessionToken(a.token)).toBe(a.tokenHash);
    expect(a.tokenHash).toHaveLength(64);
  });
});

describe("single session per account", () => {
  it("signing in ends every session the account already has, before opening the new one", async () => {
    const { prisma } = await import("./prisma");
    const { createSession } = await import("./auth");
    await createSession("user-1");
    const deleteMany = prisma!.session.deleteMany as unknown as {
      mock: { calls: unknown[][]; invocationCallOrder: number[] };
    };
    const create = prisma!.session.create as unknown as {
      mock: { calls: unknown[][]; invocationCallOrder: number[] };
    };
    // The old sessions are cleared for this user only.
    expect(deleteMany.mock.calls).toEqual([[{ where: { userId: "user-1" } }]]);
    // A new session row is opened for the same user.
    expect(create.mock.calls).toHaveLength(1);
    expect(create.mock.calls[0][0]).toMatchObject({ data: { userId: "user-1" } });
    // The clear runs before the new session is created.
    expect(deleteMany.mock.invocationCallOrder[0]).toBeLessThan(
      create.mock.invocationCallOrder[0],
    );
  });
});
