import { describe, expect, it } from "vitest";
import {
  hashPassword,
  hashSessionToken,
  isValidEmail,
  MIN_PASSWORD_LENGTH,
  newSessionToken,
  normaliseEmail,
  verifyPassword,
} from "./auth";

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
