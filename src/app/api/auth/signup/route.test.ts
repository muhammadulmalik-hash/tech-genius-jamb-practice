import { describe, expect, it, vi, beforeEach } from "vitest";
import { POST } from "./route";

// No mail credentials in tests: verification emails report
// "not-configured" and signup still succeeds with emailSent false.
delete process.env.GMAIL_USER;
delete process.env.GMAIL_APP_PASSWORD;

const mocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userCreate: vi.fn(),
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
    user: {
      findUnique: mocks.userFindUnique,
      create: mocks.userCreate,
      update: mocks.userUpdate,
    },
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
    new Request("https://example.com/api/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(body),
    }),
  );
}

describe("POST /api/auth/signup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.userFindUnique.mockResolvedValue(null);
    mocks.userCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "user-1",
      ...data,
    }));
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

  it("creates an UNVERIFIED account, sends a code, and creates NO session", async () => {
    const res = await post({
      name: "Aisha Bello",
      email: "Aisha@Example.com",
      password: "correct horse battery staple",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      needsVerification: true,
      email: "aisha@example.com",
      emailSent: false,
    });
    const created = mocks.userCreate.mock.calls[0][0].data as Record<string, unknown>;
    expect(created.email).toBe("aisha@example.com");
    expect(created.name).toBe("Aisha Bello");
    expect(String(created.passwordHash)).toMatch(/^scrypt\$/);
    expect(created.passwordHash).not.toBe("correct horse battery staple");
    // No session is created at sign-up: the account cannot sign in
    // until the code is entered.
    expect(mocks.tokenCreate).toHaveBeenCalledOnce();
    const token = mocks.tokenCreate.mock.calls[0][0].data as Record<string, unknown>;
    expect(token.codeHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("refuses a verified email with 409", async () => {
    mocks.userFindUnique.mockResolvedValue({ id: "user-1", emailVerified: true });
    const res = await post({ name: "Aisha", email: "aisha@example.com", password: "correct horse battery staple" });
    expect(res.status).toBe(409);
    expect(mocks.userCreate).not.toHaveBeenCalled();
  });

  it("refuses a dotted Gmail variant of a verified account with 409", async () => {
    // Gmail ignores dots: ke.n.nedy@gmail.com is the same inbox
    // as kennedy@gmail.com, so it is the same account — not a
    // fresh 10 free answers.
    mocks.userFindUnique.mockImplementation(
      async ({ where: { email } }: { where: { email: string } }) =>
        email === "kennedy@gmail.com" ? { id: "user-1", emailVerified: true } : null,
    );
    const res = await post({
      name: "Kennedy",
      email: "ke.n.nedy@gmail.com",
      password: "correct horse battery staple",
    });
    expect(res.status).toBe(409);
    expect(mocks.userCreate).not.toHaveBeenCalled();
  });

  it("refuses a +tag Gmail variant and a googlemail variant with 409", async () => {
    mocks.userFindUnique.mockImplementation(
      async ({ where: { email } }: { where: { email: string } }) =>
        email === "kennedy@gmail.com" ? { id: "user-1", emailVerified: true } : null,
    );
    const plus = await post({
      name: "Kennedy",
      email: "kennedy+1@gmail.com",
      password: "correct horse battery staple",
    });
    expect(plus.status).toBe(409);
    const googlemail = await post({
      name: "Kennedy",
      email: "kennedy@googlemail.com",
      password: "correct horse battery staple",
    });
    expect(googlemail.status).toBe(409);
    expect(mocks.userCreate).not.toHaveBeenCalled();
  });

  it("stores the normalised Gmail address for a dotted +tag sign-up", async () => {
    const res = await post({
      name: "Kennedy",
      email: "Ke.N.Nedy+1@Gmail.com",
      password: "correct horse battery staple",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, email: "kennedy@gmail.com" });
    const created = mocks.userCreate.mock.calls[0][0].data as Record<string, unknown>;
    expect(created.email).toBe("kennedy@gmail.com");
  });

  it("a pre-fix dotted unverified account is refreshed, not duplicated", async () => {
    // The account was stored as ke.n.nedy@gmail.com before Gmail
    // normalisation; signing up again with that address finds it
    // via the raw fallback and refreshes it instead of creating
    // a second account for the same inbox.
    mocks.userFindUnique.mockImplementation(
      async ({ where: { email } }: { where: { email: string } }) =>
        email === "ke.n.nedy@gmail.com" ? { id: "user-1", emailVerified: false } : null,
    );
    const res = await post({
      name: "Kennedy",
      email: "ke.n.nedy@gmail.com",
      password: "brand new passphrase here",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, needsVerification: true });
    expect(mocks.userCreate).not.toHaveBeenCalled();
    expect(mocks.tokenCreate).toHaveBeenCalledOnce();
  });

  it("an unverified email gets a fresh code instead of a 409", async () => {
    mocks.userFindUnique.mockResolvedValue({ id: "user-1", emailVerified: false });
    const res = await post({
      name: "Aisha Bello",
      email: "aisha@example.com",
      password: "brand new passphrase here",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, needsVerification: true });
    expect(mocks.userCreate).not.toHaveBeenCalled();
    expect(mocks.userUpdate).toHaveBeenCalledOnce();
    const updated = mocks.userUpdate.mock.calls[0][0].data as Record<string, unknown>;
    expect(String(updated.passwordHash)).toMatch(/^scrypt\$/);
    expect(mocks.tokenCreate).toHaveBeenCalledOnce();
  });

  it("refuses a common password", async () => {
    const res = await post({ name: "Aisha", email: "aisha@example.com", password: "passwordpassword" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("too common");
    expect(mocks.userCreate).not.toHaveBeenCalled();
  });

  it("refuses a short password", async () => {
    const res = await post({ name: "Aisha", email: "aisha@example.com", password: "short" });
    expect(res.status).toBe(400);
    expect(mocks.userCreate).not.toHaveBeenCalled();
  });

  it("blocks sign-up when the address already created too many accounts", async () => {
    mocks.limitFindUnique.mockResolvedValue({
      key: "signup:ip:203.0.113.7",
      count: 10,
      windowStart: new Date(),
      blockedUntil: new Date(Date.now() + 30 * 60 * 1000),
    });
    const res = await post({ name: "Aisha", email: "aisha@example.com", password: "correct horse battery staple" });
    expect(res.status).toBe(429);
    expect(mocks.userCreate).not.toHaveBeenCalled();
  });

  it("counts a created account toward the per-address cap", async () => {
    mocks.limitFindUnique.mockResolvedValue({
      key: "signup:ip:203.0.113.7",
      count: 9,
      windowStart: new Date(),
      blockedUntil: null,
    });
    const res = await post({ name: "Aisha", email: "aisha@example.com", password: "correct horse battery staple" });
    expect(res.status).toBe(200);
    expect(mocks.limitUpdate).toHaveBeenCalledOnce();
    const data = mocks.limitUpdate.mock.calls[0][0].data as Record<string, unknown>;
    expect(data.count).toBe(10);
    expect(data.blockedUntil).toBeInstanceOf(Date);
  });
});
