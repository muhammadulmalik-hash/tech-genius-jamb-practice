import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  hashVerificationCode,
  issueSigninCode,
  issueVerificationCode,
  resendSigninCode,
  resendVerificationCode,
  verifyCode,
  verifySigninCode,
  MAX_VERIFICATION_ATTEMPTS,
} from "./verification";

/**
 * The verification tokens, in memory: the real functions run
 * against this store, so expiry, attempts and single-use are
 * tested, not mocked away. The mailer is a fake transporter
 * whose sent mail is captured, so the issued code is read back
 * from the email — exactly as a student would receive it.
 */

type TokenRow = {
  id: string;
  userId: string;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  createdAt: Date;
};

type UserRow = { id: string; email: string; emailVerified: boolean; passwordHash: string | null };

const tokens = new Map<string, TokenRow>();
const users = new Map<string, UserRow>();
let nextId = 1;

const mocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  tokenFindFirst: vi.fn(),
  tokenDeleteMany: vi.fn(),
  tokenCreate: vi.fn(),
  tokenDelete: vi.fn(),
  tokenUpdate: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("./prisma", () => ({
  prisma: {
    user: { findUnique: mocks.userFindUnique, update: mocks.userUpdate },
    verificationToken: {
      findFirst: mocks.tokenFindFirst,
      deleteMany: mocks.tokenDeleteMany,
      create: mocks.tokenCreate,
      delete: mocks.tokenDelete,
      update: mocks.tokenUpdate,
    },
    $transaction: mocks.transaction,
  },
}));

const fakeMailer = () => ({ sendMail: vi.fn().mockResolvedValue({}) });

function codeFromMail(mailer: { sendMail: ReturnType<typeof vi.fn> }): string {
  const calls = mailer.sendMail.mock.calls;
  const args = calls[calls.length - 1][0] as { text: string };
  const match = args.text.match(/\b(\d{6})\b/);
  if (!match) throw new Error("no code in the sent email");
  return match[1];
}

function lastMailText(mailer: { sendMail: ReturnType<typeof vi.fn> }): string {
  const calls = mailer.sendMail.mock.calls;
  return (calls[calls.length - 1][0] as { text: string }).text;
}

function wireStore() {
  mocks.userFindUnique.mockImplementation(async ({ where: { email } }: { where: { email: string } }) =>
    [...users.values()].find((u) => u.email === email) ?? null,
  );
  mocks.userUpdate.mockImplementation(
    async ({ where: { id }, data }: { where: { id: string }; data: Partial<UserRow> }) => {
      const user = users.get(id);
      if (!user) throw new Error("user not found");
      Object.assign(user, data);
      return { ...user };
    },
  );
  mocks.tokenFindFirst.mockImplementation(
    async ({ where: { userId } }: { where: { userId: string } }) => {
      const rows = [...tokens.values()]
        .filter((t) => t.userId === userId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      return rows[0] ? { ...rows[0] } : null;
    },
  );
  mocks.tokenDeleteMany.mockImplementation(
    async ({ where: { userId } }: { where: { userId: string } }) => {
      let count = 0;
      for (const [id, row] of tokens) {
        if (row.userId === userId) {
          tokens.delete(id);
          count += 1;
        }
      }
      return { count };
    },
  );
  mocks.tokenCreate.mockImplementation(async ({ data }: { data: Omit<TokenRow, "id" | "attempts"> }) => {
    const row: TokenRow = { id: `tok-${nextId++}`, attempts: 0, ...data };
    tokens.set(row.id, row);
    return { ...row };
  });
  mocks.tokenDelete.mockImplementation(async ({ where: { id } }: { where: { id: string } }) => {
    const row = tokens.get(id);
    if (!row) throw new Error("token not found");
    tokens.delete(id);
    return { ...row };
  });
  mocks.tokenUpdate.mockImplementation(
    async ({ where: { id }, data }: { where: { id: string }; data: Partial<TokenRow> }) => {
      const row = tokens.get(id);
      if (!row) throw new Error("token not found");
      Object.assign(row, data);
      return { ...row };
    },
  );
  mocks.transaction.mockImplementation(async (ops: unknown[]) => {
    for (const op of ops) await op;
    return [];
  });
}

const NOW = new Date("2026-12-03T12:00:00.000Z");
const MINUTE = 60 * 1000;

function seedUser(
  emailVerified = false,
  email = "aisha@example.com",
  passwordHash: string | null = "scrypt$deadbeef$deadbeef",
): UserRow {
  const user: UserRow = { id: "user-1", email, emailVerified, passwordHash };
  users.set(user.id, user);
  return user;
}

describe("email verification", () => {
  beforeEach(() => {
    tokens.clear();
    users.clear();
    nextId = 1;
    vi.clearAllMocks();
    wireStore();
  });

  it("issues a code by email and verifies it, marking the account verified", async () => {
    seedUser(false);
    const mailer = fakeMailer();
    const issued = await issueVerificationCode("user-1", "aisha@example.com", mailer as never, NOW);
    expect(issued).toEqual({ ok: true, emailSent: true });
    expect(mailer.sendMail).toHaveBeenCalledOnce();
    const code = codeFromMail(mailer);

    // Only the hash is stored — never the code itself.
    const stored = [...tokens.values()][0];
    expect(stored.codeHash).toBe(hashVerificationCode(code));
    expect(stored.codeHash).not.toContain(code);

    const result = await verifyCode("aisha@example.com", code, new Date(NOW.getTime() + MINUTE));
    expect(result).toEqual({ ok: true, userId: "user-1" });
    expect(users.get("user-1")?.emailVerified).toBe(true);
    expect(tokens.size).toBe(0);
  });

  it("a sign-up code email is still worded for creating the account", async () => {
    seedUser(false);
    const mailer = fakeMailer();
    await issueVerificationCode("user-1", "aisha@example.com", mailer as never, NOW);
    const text = lastMailText(mailer);
    expect(text).toContain("finish creating your account");
    expect(text).not.toContain("signing in");
  });

  it("a used code cannot be used again", async () => {
    seedUser(false);
    const mailer = fakeMailer();
    await issueVerificationCode("user-1", "aisha@example.com", mailer as never, NOW);
    const code = codeFromMail(mailer);
    expect(await verifyCode("aisha@example.com", code, NOW)).toMatchObject({ ok: true });
    expect(await verifyCode("aisha@example.com", code, NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("wrong codes are counted, and the 5th kills the code", async () => {
    seedUser(false);
    const mailer = fakeMailer();
    await issueVerificationCode("user-1", "aisha@example.com", mailer as never, NOW);
    const code = codeFromMail(mailer);
    for (let i = 0; i < MAX_VERIFICATION_ATTEMPTS - 1; i += 1) {
      expect(await verifyCode("aisha@example.com", "000000", NOW)).toEqual({
        ok: false,
        reason: "invalid",
      });
    }
    expect(await verifyCode("aisha@example.com", "000000", NOW)).toEqual({
      ok: false,
      reason: "locked",
    });
    expect(tokens.size).toBe(0);
    // Even the right code no longer works once the code is dead.
    expect(await verifyCode("aisha@example.com", code, NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("an expired code is rejected and deleted", async () => {
    seedUser(false);
    const mailer = fakeMailer();
    await issueVerificationCode("user-1", "aisha@example.com", mailer as never, NOW);
    const code = codeFromMail(mailer);
    expect(
      await verifyCode("aisha@example.com", code, new Date(NOW.getTime() + 21 * MINUTE)),
    ).toEqual({ ok: false, reason: "expired" });
    expect(tokens.size).toBe(0);
  });

  it("an unknown email and a missing code both read as invalid", async () => {
    expect(await verifyCode("ghost@example.com", "123456", NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
    seedUser(false);
    expect(await verifyCode("aisha@example.com", "123456", NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("an already-verified account cannot be signed into with any code", async () => {
    // No live code exists for a verified account, so any code is
    // invalid. (An earlier version returned success here — that
    // would have let anyone sign in as any account with any six
    // digits, knowing only the email.)
    seedUser(true);
    expect(await verifyCode("aisha@example.com", "123456", NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("resend is refused within a minute of the last code", async () => {
    seedUser(false);
    const mailer = fakeMailer();
    await issueVerificationCode("user-1", "aisha@example.com", mailer as never, NOW);
    const again = await issueVerificationCode(
      "user-1",
      "aisha@example.com",
      mailer as never,
      new Date(NOW.getTime() + 30 * 1000),
    );
    expect(again).toEqual({ ok: false, reason: "cooldown", retryAfterSeconds: 30 });
    expect(mailer.sendMail).toHaveBeenCalledOnce();
  });

  it("resend after a minute issues a fresh code and kills the old one", async () => {
    seedUser(false);
    const mailer = fakeMailer();
    await issueVerificationCode("user-1", "aisha@example.com", mailer as never, NOW);
    const firstCode = codeFromMail(mailer);
    const again = await resendVerificationCode(
      "aisha@example.com",
      mailer as never,
      new Date(NOW.getTime() + 61 * 1000),
    );
    expect(again).toEqual({ ok: true, sent: true });
    expect(tokens.size).toBe(1);
    expect(await verifyCode("aisha@example.com", firstCode, NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
    const secondCode = codeFromMail(mailer);
    expect(await verifyCode("aisha@example.com", secondCode, NOW)).toMatchObject({ ok: true });
  });

  it("resend sends nothing for an unknown or already-verified email", async () => {
    const mailer = fakeMailer();
    expect(
      await resendVerificationCode("ghost@example.com", mailer as never, NOW),
    ).toEqual({ ok: true, sent: false });
    seedUser(true);
    expect(
      await resendVerificationCode("aisha@example.com", mailer as never, NOW),
    ).toEqual({ ok: true, sent: false });
    expect(mailer.sendMail).not.toHaveBeenCalled();
  });

  it("a failed send still leaves the account to resend later", async () => {
    seedUser(false);
    const failingMailer = { sendMail: vi.fn().mockRejectedValue(new Error("SMTP down")) };
    const issued = await issueVerificationCode(
      "user-1",
      "aisha@example.com",
      failingMailer as never,
      NOW,
    );
    expect(issued).toEqual({ ok: true, emailSent: false });
    expect(tokens.size).toBe(1);
  });

  it("a pre-fix dotted Gmail account verifies with its dotted address and is migrated", async () => {
    // The account was stored as ke.n.nedy@gmail.com before Gmail
    // normalisation. The code went to that address; entering it
    // with the dotted address finds the account via the raw
    // fallback and migrates the stored email.
    seedUser(false, "ke.n.nedy@gmail.com");
    const mailer = fakeMailer();
    await issueVerificationCode("user-1", "ke.n.nedy@gmail.com", mailer as never, NOW);
    const code = codeFromMail(mailer);
    const result = await verifyCode("ke.n.nedy@gmail.com", code, new Date(NOW.getTime() + MINUTE));
    expect(result).toEqual({ ok: true, userId: "user-1" });
    expect(users.get("user-1")?.emailVerified).toBe(true);
    expect(users.get("user-1")?.email).toBe("kennedy@gmail.com");
  });

  it("resend to a pre-fix dotted Gmail account sends to the migrated address", async () => {
    seedUser(false, "ke.n.nedy@gmail.com");
    const mailer = fakeMailer();
    await issueVerificationCode("user-1", "ke.n.nedy@gmail.com", mailer as never, NOW);
    const again = await resendVerificationCode(
      "ke.n.nedy@gmail.com",
      mailer as never,
      new Date(NOW.getTime() + 61 * 1000),
    );
    expect(again).toEqual({ ok: true, sent: true });
    expect(users.get("user-1")?.email).toBe("kennedy@gmail.com");
    const sentTo = (mailer.sendMail.mock.calls[1][0] as { to: string }).to;
    expect(sentTo).toBe("kennedy@gmail.com");
  });
});

describe("sign-in codes", () => {
  beforeEach(() => {
    tokens.clear();
    users.clear();
    nextId = 1;
    vi.clearAllMocks();
    wireStore();
  });

  it("a sign-in code email is worded for signing in, not creating an account", async () => {
    seedUser(true);
    const mailer = fakeMailer();
    await issueSigninCode("user-1", "aisha@example.com", mailer as never, NOW);
    const text = lastMailText(mailer);
    expect(text).toContain("finish signing in");
    expect(text).not.toContain("creating your account");
    // The code in that email still verifies the sign-in.
    const code = codeFromMail(mailer);
    expect(await verifySigninCode("aisha@example.com", code, NOW)).toMatchObject({ ok: true });
  });

  it("a sign-in code works for a verified password account and is single-use", async () => {
    seedUser(true);
    const mailer = fakeMailer();
    await issueSigninCode("user-1", "aisha@example.com", mailer as never, NOW);
    const code = codeFromMail(mailer);

    const result = await verifySigninCode("aisha@example.com", code, new Date(NOW.getTime() + MINUTE));
    expect(result).toEqual({ ok: true, userId: "user-1" });
    // The account was already verified — the code changes nothing
    // about that — and the code is gone after one use.
    expect(users.get("user-1")?.emailVerified).toBe(true);
    expect(tokens.size).toBe(0);
    expect(await verifySigninCode("aisha@example.com", code, NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("a sign-in code refuses a Google-only account, even with a live code", async () => {
    // A Google account has no password, so it can never reach
    // the code step — but the check refuses it anyway, so a code
    // alone can never sign in as an account that has no password.
    seedUser(true, "aisha@example.com", null);
    const mailer = fakeMailer();
    await issueSigninCode("user-1", "aisha@example.com", mailer as never, NOW);
    const code = codeFromMail(mailer);
    expect(await verifySigninCode("aisha@example.com", code, NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
    // The refused code is still live for nobody — it was never
    // checked, so it was not consumed.
    expect(tokens.size).toBe(1);
  });

  it("a wrong sign-in code is counted, and the 5th kills the code", async () => {
    seedUser(true);
    const mailer = fakeMailer();
    await issueSigninCode("user-1", "aisha@example.com", mailer as never, NOW);
    const code = codeFromMail(mailer);
    for (let i = 0; i < MAX_VERIFICATION_ATTEMPTS - 1; i += 1) {
      expect(await verifySigninCode("aisha@example.com", "000000", NOW)).toEqual({
        ok: false,
        reason: "invalid",
      });
    }
    expect(await verifySigninCode("aisha@example.com", "000000", NOW)).toEqual({
      ok: false,
      reason: "locked",
    });
    expect(tokens.size).toBe(0);
    expect(await verifySigninCode("aisha@example.com", code, NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("an expired sign-in code is rejected and deleted", async () => {
    seedUser(true);
    const mailer = fakeMailer();
    await issueSigninCode("user-1", "aisha@example.com", mailer as never, NOW);
    const code = codeFromMail(mailer);
    expect(
      await verifySigninCode("aisha@example.com", code, new Date(NOW.getTime() + 21 * MINUTE)),
    ).toEqual({ ok: false, reason: "expired" });
    expect(tokens.size).toBe(0);
  });

  it("a sign-in resend issues a fresh code to a verified password account", async () => {
    seedUser(true);
    const mailer = fakeMailer();
    await issueSigninCode("user-1", "aisha@example.com", mailer as never, NOW);
    const firstCode = codeFromMail(mailer);
    const again = await resendSigninCode(
      "aisha@example.com",
      mailer as never,
      new Date(NOW.getTime() + 61 * 1000),
    );
    expect(again).toEqual({ ok: true, sent: true });
    expect(tokens.size).toBe(1);
    expect(await verifySigninCode("aisha@example.com", firstCode, NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
    const secondCode = codeFromMail(mailer);
    expect(await verifySigninCode("aisha@example.com", secondCode, NOW)).toMatchObject({
      ok: true,
    });
  });

  it("a sign-in resend is refused within a minute of the last code", async () => {
    seedUser(true);
    const mailer = fakeMailer();
    await issueSigninCode("user-1", "aisha@example.com", mailer as never, NOW);
    const again = await resendSigninCode(
      "aisha@example.com",
      mailer as never,
      new Date(NOW.getTime() + 30 * 1000),
    );
    expect(again).toEqual({ ok: false, reason: "cooldown", retryAfterSeconds: 30 });
    expect(mailer.sendMail).toHaveBeenCalledOnce();
  });

  it("a sign-in resend sends nothing for unknown, unverified or Google-only accounts", async () => {
    const mailer = fakeMailer();
    expect(await resendSigninCode("ghost@example.com", mailer as never, NOW)).toEqual({
      ok: true,
      sent: false,
    });
    seedUser(false);
    expect(await resendSigninCode("aisha@example.com", mailer as never, NOW)).toEqual({
      ok: true,
      sent: false,
    });
    seedUser(true, "aisha@example.com", null);
    expect(await resendSigninCode("aisha@example.com", mailer as never, NOW)).toEqual({
      ok: true,
      sent: false,
    });
    expect(mailer.sendMail).not.toHaveBeenCalled();
  });
});
