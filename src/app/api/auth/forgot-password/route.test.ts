import { describe, expect, it, vi, beforeEach } from "vitest";
import { POST } from "./route";

// No mail credentials in tests: reset emails report
// "not-configured" and the route still answers the same way.
delete process.env.GMAIL_USER;
delete process.env.GMAIL_APP_PASSWORD;

const mocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  resetFindFirst: vi.fn(),
  resetDeleteMany: vi.fn(),
  resetCreate: vi.fn(),
  limitFindUnique: vi.fn(),
  limitUpsert: vi.fn(),
  limitUpdate: vi.fn(),
  limitDeleteMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: mocks.userFindUnique },
    passwordReset: {
      findFirst: mocks.resetFindFirst,
      deleteMany: mocks.resetDeleteMany,
      create: mocks.resetCreate,
    },
    authRateLimit: {
      findUnique: mocks.limitFindUnique,
      upsert: mocks.limitUpsert,
      update: mocks.limitUpdate,
      deleteMany: mocks.limitDeleteMany,
    },
  },
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ set: vi.fn(), get: vi.fn(), delete: vi.fn() })),
}));

function post(body: unknown, ip = "203.0.113.7") {
  return POST(
    new Request("https://example.com/api/auth/forgot-password", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(body),
    }),
  );
}

const GENERIC = "If an account exists for that email, a reset email was sent.";

describe("POST /api/auth/forgot-password", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.userFindUnique.mockResolvedValue({
      id: "user-1",
      email: "aisha@example.com",
      emailVerified: true,
    });
    mocks.resetFindFirst.mockResolvedValue(null);
    mocks.resetDeleteMany.mockResolvedValue({ count: 0 });
    mocks.resetCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "reset-1",
      ...data,
    }));
    mocks.limitFindUnique.mockResolvedValue(null);
    mocks.limitUpsert.mockResolvedValue({});
    mocks.limitUpdate.mockResolvedValue({});
    mocks.limitDeleteMany.mockResolvedValue({ count: 0 });
  });

  it("sends a reset link to a verified account", async () => {
    const res = await post({ email: "aisha@example.com" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, message: GENERIC });
    expect(mocks.resetCreate).toHaveBeenCalledOnce();
    const created = mocks.resetCreate.mock.calls[0][0].data as Record<string, unknown>;
    expect(created.tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("an unknown email gets the same answer, and no link is created", async () => {
    mocks.userFindUnique.mockResolvedValue(null);
    const res = await post({ email: "ghost@example.com" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, message: GENERIC });
    expect(mocks.resetCreate).not.toHaveBeenCalled();
  });

  it("an unverified email gets the same answer, and no link is created", async () => {
    mocks.userFindUnique.mockResolvedValue({
      id: "user-1",
      email: "aisha@example.com",
      emailVerified: false,
    });
    const res = await post({ email: "aisha@example.com" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, message: GENERIC });
    expect(mocks.resetCreate).not.toHaveBeenCalled();
  });

  it("a malformed email gets the same answer", async () => {
    const res = await post({ email: "not-an-email" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, message: GENERIC });
    expect(mocks.resetCreate).not.toHaveBeenCalled();
  });

  it("blocks reset requests when the address asked too often", async () => {
    mocks.limitFindUnique.mockResolvedValue({
      key: "forgot:ip:203.0.113.7",
      count: 10,
      windowStart: new Date(),
      blockedUntil: new Date(Date.now() + 30 * 60 * 1000),
    });
    const res = await post({ email: "aisha@example.com" });
    expect(res.status).toBe(429);
    expect(mocks.resetCreate).not.toHaveBeenCalled();
  });
});
