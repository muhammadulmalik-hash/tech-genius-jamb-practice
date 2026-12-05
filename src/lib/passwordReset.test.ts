import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  consumePasswordReset,
  hashResetToken,
  newResetToken,
  requestPasswordReset,
} from "./passwordReset";

/**
 * The reset tokens, in memory: the real functions run against
 * this store, so expiry, single-use and session clearing are
 * tested, not mocked away. The mailer is a fake transporter
 * whose sent mail is captured, so the issued link is read back
 * from the email — exactly as a student would receive it.
 */

type ResetRow = {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  createdAt: Date;
};

type UserRow = { id: string; email: string; emailVerified: boolean; passwordHash: string };

const resets = new Map<string, ResetRow>();
const users = new Map<string, UserRow>();
const deletedSessions: string[] = [];
let nextId = 1;

const mocks = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  resetFindFirst: vi.fn(),
  resetFindUnique: vi.fn(),
  resetDeleteMany: vi.fn(),
  resetCreate: vi.fn(),
  resetDelete: vi.fn(),
  sessionDeleteMany: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("./prisma", () => ({
  prisma: {
    user: { findUnique: mocks.userFindUnique, update: mocks.userUpdate },
    passwordReset: {
      findFirst: mocks.resetFindFirst,
      findUnique: mocks.resetFindUnique,
      deleteMany: mocks.resetDeleteMany,
      create: mocks.resetCreate,
      delete: mocks.resetDelete,
    },
    session: { deleteMany: mocks.sessionDeleteMany },
    $transaction: mocks.transaction,
  },
}));

const fakeMailer = () => ({ sendMail: vi.fn().mockResolvedValue({}) });

function tokenFromMail(mailer: { sendMail: ReturnType<typeof vi.fn> }): string {
  const calls = mailer.sendMail.mock.calls;
  const args = calls[calls.length - 1][0] as { text: string };
  const match = args.text.match(/token=([0-9a-f]{64})/);
  if (!match) throw new Error("no reset token in the sent email");
  return match[1];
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
  mocks.resetFindFirst.mockImplementation(
    async ({ where: { userId } }: { where: { userId: string } }) => {
      const rows = [...resets.values()]
        .filter((r) => r.userId === userId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      return rows[0] ? { ...rows[0] } : null;
    },
  );
  mocks.resetFindUnique.mockImplementation(
    async ({ where: { tokenHash } }: { where: { tokenHash: string } }) =>
      [...resets.values()].find((r) => r.tokenHash === tokenHash) ?? null,
  );
  mocks.resetDeleteMany.mockImplementation(
    async ({ where: { userId } }: { where: { userId: string } }) => {
      let count = 0;
      for (const [id, row] of resets) {
        if (row.userId === userId) {
          resets.delete(id);
          count += 1;
        }
      }
      return { count };
    },
  );
  mocks.resetCreate.mockImplementation(async ({ data }: { data: Omit<ResetRow, "id"> }) => {
    const row: ResetRow = { id: `reset-${nextId++}`, ...data };
    resets.set(row.id, row);
    return { ...row };
  });
  mocks.resetDelete.mockImplementation(async ({ where: { id } }: { where: { id: string } }) => {
    const row = resets.get(id);
    if (!row) throw new Error("reset not found");
    resets.delete(id);
    return { ...row };
  });
  mocks.sessionDeleteMany.mockImplementation(
    async ({ where: { userId } }: { where: { userId: string } }) => {
      deletedSessions.push(userId);
      return { count: 1 };
    },
  );
  mocks.transaction.mockImplementation(async (ops: unknown[]) => {
    for (const op of ops) await op;
    return [];
  });
}

const NOW = new Date("2026-12-03T12:00:00.000Z");
const MINUTE = 60 * 1000;

function seedUser(emailVerified = true, email = "aisha@example.com"): UserRow {
  const user: UserRow = {
    id: "user-1",
    email,
    emailVerified,
    passwordHash: "scrypt$old$hash",
  };
  users.set(user.id, user);
  return user;
}

describe("password reset", () => {
  beforeEach(() => {
    resets.clear();
    users.clear();
    deletedSessions.length = 0;
    nextId = 1;
    vi.clearAllMocks();
    wireStore();
  });

  it("generates a token whose hash is stable and unique per token", () => {
    const a = newResetToken();
    const b = newResetToken();
    expect(a.token).not.toBe(b.token);
    expect(hashResetToken(a.token)).toBe(a.tokenHash);
    expect(a.tokenHash).toHaveLength(64);
  });

  it("sends a reset link to a verified account, and the link works once", async () => {
    seedUser(true);
    const mailer = fakeMailer();
    const requested = await requestPasswordReset("aisha@example.com", mailer as never, NOW);
    expect(requested).toEqual({ ok: true, sent: true });
    expect(mailer.sendMail).toHaveBeenCalledOnce();
    const token = tokenFromMail(mailer);

    // Only the hash is stored — never the token itself.
    const stored = [...resets.values()][0];
    expect(stored.tokenHash).toBe(hashResetToken(token));
    expect(stored.tokenHash).not.toContain(token);

    const used = await consumePasswordReset(token, "scrypt$new$hash", new Date(NOW.getTime() + MINUTE));
    expect(used).toEqual({ ok: true, userId: "user-1" });
    expect(users.get("user-1")?.passwordHash).toBe("scrypt$new$hash");
    expect(resets.size).toBe(0);
    expect(deletedSessions).toEqual(["user-1"]);

    // The same link cannot be used again.
    expect(await consumePasswordReset(token, "scrypt$other$hash", NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(users.get("user-1")?.passwordHash).toBe("scrypt$new$hash");
  });

  it("sends nothing for an unknown or unverified email", async () => {
    const mailer = fakeMailer();
    expect(await requestPasswordReset("ghost@example.com", mailer as never, NOW)).toEqual({
      ok: true,
      sent: false,
    });
    seedUser(false);
    expect(await requestPasswordReset("aisha@example.com", mailer as never, NOW)).toEqual({
      ok: true,
      sent: false,
    });
    expect(mailer.sendMail).not.toHaveBeenCalled();
  });

  it("sends at most one link every 5 minutes per account", async () => {
    seedUser(true);
    const mailer = fakeMailer();
    await requestPasswordReset("aisha@example.com", mailer as never, NOW);
    expect(
      await requestPasswordReset("aisha@example.com", mailer as never, new Date(NOW.getTime() + 2 * MINUTE)),
    ).toEqual({ ok: true, sent: false });
    expect(mailer.sendMail).toHaveBeenCalledOnce();
    expect(
      await requestPasswordReset("aisha@example.com", mailer as never, new Date(NOW.getTime() + 6 * MINUTE)),
    ).toEqual({ ok: true, sent: true });
    expect(mailer.sendMail).toHaveBeenCalledTimes(2);
  });

  it("an expired link is rejected and deleted", async () => {
    seedUser(true);
    const mailer = fakeMailer();
    await requestPasswordReset("aisha@example.com", mailer as never, NOW);
    const token = tokenFromMail(mailer);
    expect(
      await consumePasswordReset(token, "scrypt$new$hash", new Date(NOW.getTime() + 61 * MINUTE)),
    ).toEqual({ ok: false, reason: "expired" });
    expect(resets.size).toBe(0);
    expect(users.get("user-1")?.passwordHash).toBe("scrypt$old$hash");
  });

  it("an unknown token is rejected", async () => {
    expect(await consumePasswordReset("00".repeat(32), "scrypt$new$hash", NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("a pre-fix dotted Gmail account gets its reset link and is migrated", async () => {
    // The account was stored as ke.n.nedy@gmail.com before Gmail
    // normalisation. Asking with that address finds it via the
    // raw fallback, migrates the stored email, and the link goes
    // to the canonical address (the same inbox).
    seedUser(true, "ke.n.nedy@gmail.com");
    const mailer = fakeMailer();
    const requested = await requestPasswordReset("ke.n.nedy@gmail.com", mailer as never, NOW);
    expect(requested).toEqual({ ok: true, sent: true });
    expect(users.get("user-1")?.email).toBe("kennedy@gmail.com");
    const sentTo = (mailer.sendMail.mock.calls[0][0] as { to: string }).to;
    expect(sentTo).toBe("kennedy@gmail.com");
    // And the link in that email works.
    const token = tokenFromMail(mailer);
    const used = await consumePasswordReset(token, "scrypt$new$hash", new Date(NOW.getTime() + MINUTE));
    expect(used).toEqual({ ok: true, userId: "user-1" });
  });

  it("a +tag Gmail variant reaches the canonical account's reset flow", async () => {
    seedUser(true, "kennedy@gmail.com");
    const mailer = fakeMailer();
    const requested = await requestPasswordReset("kennedy+1@gmail.com", mailer as never, NOW);
    expect(requested).toEqual({ ok: true, sent: true });
    const sentTo = (mailer.sendMail.mock.calls[0][0] as { to: string }).to;
    expect(sentTo).toBe("kennedy@gmail.com");
  });
});
