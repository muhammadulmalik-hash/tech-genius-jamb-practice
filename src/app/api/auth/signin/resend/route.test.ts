import { describe, expect, it, vi, beforeEach } from "vitest";
import { POST } from "./route";

// No mail credentials in tests: resends report "not-configured"
// and the route still answers the same generic message.
delete process.env.GMAIL_USER;
delete process.env.GMAIL_APP_PASSWORD;

const mocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  tokenFindFirst: vi.fn(),
  tokenDeleteMany: vi.fn(),
  tokenCreate: vi.fn(),
  limitFindUnique: vi.fn(),
  limitUpsert: vi.fn(),
  limitUpdate: vi.fn(),
  limitDeleteMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: mocks.userFindUnique, update: mocks.userUpdate },
    verificationToken: {
      findFirst: mocks.tokenFindFirst,
      deleteMany: mocks.tokenDeleteMany,
      create: mocks.tokenCreate,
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
    new Request("https://example.com/api/auth/signin/resend", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(body),
    }),
  );
}

const GENERIC = "Check your inbox for a new code.";

describe("POST /api/auth/signin/resend", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.userFindUnique.mockResolvedValue({
      id: "user-1",
      email: "aisha@example.com",
      emailVerified: true,
      passwordHash: "scrypt$deadbeef$deadbeef",
    });
    mocks.userUpdate.mockResolvedValue({});
    mocks.tokenFindFirst.mockResolvedValue(null);
    mocks.tokenDeleteMany.mockResolvedValue({ count: 0 });
    mocks.tokenCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "tok-1",
      attempts: 0,
      ...data,
    }));
    mocks.limitFindUnique.mockResolvedValue(null);
    mocks.limitUpsert.mockResolvedValue({});
    mocks.limitUpdate.mockResolvedValue({});
    mocks.limitDeleteMany.mockResolvedValue({ count: 0 });
  });

  it("sends a fresh sign-in code to a verified password account", async () => {
    const res = await post({ email: "aisha@example.com" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, message: GENERIC });
    expect(mocks.tokenCreate).toHaveBeenCalledOnce();
  });

  it("an unknown email gets the same answer, and nothing is sent", async () => {
    mocks.userFindUnique.mockResolvedValue(null);
    const res = await post({ email: "ghost@example.com" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, message: GENERIC });
    expect(mocks.tokenCreate).not.toHaveBeenCalled();
  });

  it("an unverified email gets the same answer, and nothing is sent", async () => {
    mocks.userFindUnique.mockResolvedValue({
      id: "user-1",
      email: "aisha@example.com",
      emailVerified: false,
      passwordHash: "scrypt$deadbeef$deadbeef",
    });
    const res = await post({ email: "aisha@example.com" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, message: GENERIC });
    expect(mocks.tokenCreate).not.toHaveBeenCalled();
  });

  it("a Google-only account gets the same answer, and nothing is sent", async () => {
    mocks.userFindUnique.mockResolvedValue({
      id: "user-1",
      email: "aisha@example.com",
      emailVerified: true,
      passwordHash: null,
    });
    const res = await post({ email: "aisha@example.com" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, message: GENERIC });
    expect(mocks.tokenCreate).not.toHaveBeenCalled();
  });

  it("a code asked for a moment ago is refused with 429", async () => {
    mocks.tokenFindFirst.mockResolvedValue({
      id: "tok-1",
      userId: "user-1",
      codeHash: "00".repeat(32),
      expiresAt: new Date(Date.now() + 20 * 60 * 1000),
      attempts: 0,
      createdAt: new Date(),
    });
    const res = await post({ email: "aisha@example.com" });
    expect(res.status).toBe(429);
    expect((await res.json()).error).toContain("just sent");
    expect(mocks.tokenCreate).not.toHaveBeenCalled();
  });

  it("blocks resends when the address asked too often", async () => {
    mocks.limitFindUnique.mockResolvedValue({
      key: "verify-resend:ip:203.0.113.7",
      count: 10,
      windowStart: new Date(),
      blockedUntil: new Date(Date.now() + 30 * 60 * 1000),
    });
    const res = await post({ email: "aisha@example.com" });
    expect(res.status).toBe(429);
    expect(mocks.tokenCreate).not.toHaveBeenCalled();
  });
});
