import { describe, expect, it, vi, beforeEach } from "vitest";
import { POST } from "./route";
import { hashPassword } from "@/lib/auth";

const mocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  limitFindUnique: vi.fn(),
  limitUpsert: vi.fn(),
  limitUpdate: vi.fn(),
  limitDeleteMany: vi.fn(),
  createSession: vi.fn(),
  issueCode: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: mocks.userFindUnique, update: mocks.userUpdate },
    authRateLimit: {
      findUnique: mocks.limitFindUnique,
      upsert: mocks.limitUpsert,
      update: mocks.limitUpdate,
      deleteMany: mocks.limitDeleteMany,
    },
  },
}));

vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  createSession: mocks.createSession,
}));

vi.mock("@/lib/verification", () => ({
  issueVerificationCode: mocks.issueCode,
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ set: vi.fn(), get: vi.fn(), delete: vi.fn() })),
}));

function post(body: unknown, ip = "203.0.113.7") {
  return POST(
    new Request("https://example.com/api/auth/signin", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(body),
    }),
  );
}

const PASSWORD = "correct horse battery staple";

describe("POST /api/auth/signin", () => {
  let passwordHash: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    passwordHash = await hashPassword(PASSWORD);
    mocks.userFindUnique.mockResolvedValue({
      id: "user-1",
      name: "Aisha Bello",
      email: "aisha@example.com",
      passwordHash,
      emailVerified: true,
    });
    mocks.limitFindUnique.mockResolvedValue(null);
    mocks.limitUpsert.mockResolvedValue({});
    mocks.limitUpdate.mockResolvedValue({});
    mocks.limitDeleteMany.mockResolvedValue({ count: 1 });
    mocks.userUpdate.mockResolvedValue({});
    mocks.createSession.mockResolvedValue(undefined);
    mocks.issueCode.mockResolvedValue({ ok: true, emailSent: true });
  });

  it("a correct password sends a sign-in code and creates NO session yet", async () => {
    const res = await post({ email: "aisha@example.com", password: PASSWORD });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      needsSigninCode: true,
      email: "aisha@example.com",
      emailSent: true,
    });
    // Step 1 only: the code goes out, and no session exists
    // until the code is entered (see /api/auth/signin/verify).
    expect(mocks.issueCode).toHaveBeenCalledWith("user-1", "aisha@example.com");
    expect(mocks.createSession).not.toHaveBeenCalled();
    expect(mocks.limitDeleteMany).toHaveBeenCalledWith({
      where: { key: "signin:account:aisha@example.com" },
    });
  });

  it("a code asked for a moment ago is refused with 429", async () => {
    mocks.issueCode.mockResolvedValue({ ok: false, reason: "cooldown", retryAfterSeconds: 45 });
    const res = await post({ email: "aisha@example.com", password: PASSWORD });
    expect(res.status).toBe(429);
    expect((await res.json()).error).toContain("just sent");
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("signs in with a dotted Gmail variant of the canonical account", async () => {
    // Gmail ignores dots: ke.n.nedy@gmail.com is the same inbox
    // as kennedy@gmail.com, so it signs into that account.
    mocks.userFindUnique.mockImplementation(
      async ({ where: { email } }: { where: { email: string } }) =>
        email === "kennedy@gmail.com"
          ? {
              id: "user-1",
              name: "Kennedy",
              email: "kennedy@gmail.com",
              passwordHash,
              emailVerified: true,
            }
          : null,
    );
    const res = await post({ email: "ke.n.nedy@gmail.com", password: PASSWORD });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      needsSigninCode: true,
      email: "kennedy@gmail.com",
      emailSent: true,
    });
    expect(mocks.issueCode).toHaveBeenCalledWith("user-1", "kennedy@gmail.com");
    expect(mocks.createSession).not.toHaveBeenCalled();
    // The canonical account was already stored normalised, so no
    // migration ran.
    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });

  it("a pre-fix dotted account still signs in, and its stored email is migrated", async () => {
    // The account was stored as ke.n.nedy@gmail.com before Gmail
    // normalisation; signing in with that address finds it via
    // the raw fallback and migrates the stored email.
    mocks.userFindUnique.mockImplementation(
      async ({ where: { email } }: { where: { email: string } }) =>
        email === "ke.n.nedy@gmail.com"
          ? {
              id: "user-1",
              name: "Kennedy",
              email: "ke.n.nedy@gmail.com",
              passwordHash,
              emailVerified: true,
            }
          : null,
    );
    const res = await post({ email: "ke.n.nedy@gmail.com", password: PASSWORD });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      needsSigninCode: true,
      email: "kennedy@gmail.com",
      emailSent: true,
    });
    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { email: "kennedy@gmail.com" },
    });
    expect(mocks.issueCode).toHaveBeenCalledWith("user-1", "kennedy@gmail.com");
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("a non-Gmail dotted address is looked up exactly once, as typed", async () => {
    mocks.userFindUnique.mockResolvedValue({
      id: "user-1",
      name: "John Doe",
      email: "john.doe@yahoo.com",
      passwordHash,
      emailVerified: true,
    });
    const res = await post({ email: "john.doe@yahoo.com", password: PASSWORD });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      needsSigninCode: true,
      email: "john.doe@yahoo.com",
      emailSent: true,
    });
    // Dots are significant outside Gmail, so raw and normalised
    // are the same address and there is no second lookup.
    expect(mocks.userFindUnique).toHaveBeenCalledTimes(1);
    expect(mocks.userFindUnique).toHaveBeenCalledWith({ where: { email: "john.doe@yahoo.com" } });
    expect(mocks.userUpdate).not.toHaveBeenCalled();
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("a wrong password reads exactly like an unknown email, and sends no code", async () => {
    const wrongPassword = await post({ email: "aisha@example.com", password: "wrong password here" });
    expect(wrongPassword.status).toBe(401);
    expect(await wrongPassword.json()).toEqual({
      error: "That email and password do not match an account.",
    });
    expect(mocks.issueCode).not.toHaveBeenCalled();
    expect(mocks.createSession).not.toHaveBeenCalled();
    mocks.userFindUnique.mockResolvedValue(null);
    const unknownEmail = await post({ email: "ghost@example.com", password: "wrong password here" });
    expect(unknownEmail.status).toBe(401);
    expect(await unknownEmail.json()).toEqual({
      error: "That email and password do not match an account.",
    });
    expect(mocks.issueCode).not.toHaveBeenCalled();
  });

  it("a Google-only account has no password to check, so it reads as a wrong password", async () => {
    // Google accounts sign in through Google, never with a
    // password — the password step must not send them a code.
    mocks.userFindUnique.mockResolvedValue({
      id: "user-1",
      name: "Aisha Bello",
      email: "aisha@example.com",
      passwordHash: null,
      emailVerified: true,
    });
    const res = await post({ email: "aisha@example.com", password: PASSWORD });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: "That email and password do not match an account.",
    });
    expect(mocks.issueCode).not.toHaveBeenCalled();
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("a wrong password counts against the account and the address", async () => {
    const res = await post({ email: "aisha@example.com", password: "wrong password here" });
    expect(res.status).toBe(401);
    expect(mocks.createSession).not.toHaveBeenCalled();
    // One hit for the account key, one for the IP key.
    expect(mocks.limitUpsert).toHaveBeenCalledTimes(2);
    const keys = mocks.limitUpsert.mock.calls.map(
      (call) => (call[0] as { where: { key: string } }).where.key,
    );
    expect(keys).toContain("signin:account:aisha@example.com");
    expect(keys).toContain("signin:ip:203.0.113.7");
  });

  it("an unknown email counts only against the address", async () => {
    mocks.userFindUnique.mockResolvedValue(null);
    const res = await post({ email: "ghost@example.com", password: "wrong password here" });
    expect(res.status).toBe(401);
    expect(mocks.limitUpsert).toHaveBeenCalledOnce();
    expect(
      (mocks.limitUpsert.mock.calls[0][0] as { where: { key: string } }).where.key,
    ).toBe("signin:ip:203.0.113.7");
  });

  it("a correct password for an unverified email does NOT sign in", async () => {
    mocks.userFindUnique.mockResolvedValue({
      id: "user-1",
      name: "Aisha Bello",
      email: "aisha@example.com",
      passwordHash,
      emailVerified: false,
    });
    const res = await post({ email: "aisha@example.com", password: PASSWORD });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "Please verify your email before signing in.",
      needsVerification: true,
      email: "aisha@example.com",
    });
    expect(mocks.createSession).not.toHaveBeenCalled();
    // A correct password is not a failure: nothing is counted —
    // and no sign-in code is sent to an unverified account.
    expect(mocks.limitUpsert).not.toHaveBeenCalled();
    expect(mocks.limitUpdate).not.toHaveBeenCalled();
    expect(mocks.issueCode).not.toHaveBeenCalled();
  });

  it("blocks sign-in when the account is locked out", async () => {
    mocks.limitFindUnique.mockImplementation(async ({ where: { key } }: { where: { key: string } }) =>
      key === "signin:account:aisha@example.com"
        ? {
            key,
            count: 5,
            windowStart: new Date(),
            blockedUntil: new Date(Date.now() + 10 * 60 * 1000),
          }
        : null,
    );
    const res = await post({ email: "aisha@example.com", password: PASSWORD });
    expect(res.status).toBe(429);
    expect((await res.json()).error).toContain("Too many sign-in attempts");
    expect(mocks.userFindUnique).not.toHaveBeenCalled();
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("blocks sign-in when the address is locked out", async () => {
    mocks.limitFindUnique.mockImplementation(async ({ where: { key } }: { where: { key: string } }) =>
      key === "signin:ip:203.0.113.7"
        ? {
            key,
            count: 30,
            windowStart: new Date(),
            blockedUntil: new Date(Date.now() + 10 * 60 * 1000),
          }
        : null,
    );
    const res = await post({ email: "aisha@example.com", password: PASSWORD });
    expect(res.status).toBe(429);
    expect(mocks.userFindUnique).not.toHaveBeenCalled();
  });
});
