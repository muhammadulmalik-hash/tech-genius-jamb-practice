import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  findUserByEmail,
  hashPassword,
  hashSessionToken,
  isValidEmail,
  MIN_PASSWORD_LENGTH,
  newSessionToken,
  normaliseEmail,
  verifyPassword,
} from "./auth";

type StoredUser = { id: string; email: string };

const userStore = vi.hoisted(() => ({
  users: new Map<string, StoredUser>(),
  failUpdate: false,
}));

vi.mock("./prisma", () => {
  const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
  const create = vi.fn().mockResolvedValue({});
  const $transaction = vi.fn(async (ops: unknown[]) => {
    // Run the queued operations in order, as a transaction would.
    for (const op of ops) await op;
    return [];
  });
  const userFindUnique = vi.fn(
    async ({ where: { email } }: { where: { email: string } }) =>
      [...userStore.users.values()].find((u) => u.email === email) ?? null,
  );
  const userUpdate = vi.fn(
    async ({ where: { id }, data }: { where: { id: string }; data: Partial<StoredUser> }) => {
      if (userStore.failUpdate) throw new Error("unique constraint");
      const user = userStore.users.get(id);
      if (!user) throw new Error("user not found");
      Object.assign(user, data);
      return { ...user };
    },
  );
  return {
    prisma: {
      session: { deleteMany, create },
      user: { findUnique: userFindUnique, update: userUpdate },
      $transaction,
    },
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

  it("strips Gmail dots and +tags: all variants are one inbox", () => {
    // The TikTok free-trial bypass: without this, kennedy,
    // ke.n.nedy and kennedy+1 are three accounts for one inbox.
    expect(normaliseEmail("ke.n.nedy@gmail.com")).toBe("kennedy@gmail.com");
    expect(normaliseEmail("kennedy+1@gmail.com")).toBe("kennedy@gmail.com");
    expect(normaliseEmail("ke.n.nedy+news@gmail.com")).toBe("kennedy@gmail.com");
    expect(normaliseEmail("kennedy@gmail.com")).toBe("kennedy@gmail.com");
  });

  it("maps googlemail.com to gmail.com, with case and spaces", () => {
    expect(normaliseEmail("kennedy@googlemail.com")).toBe("kennedy@gmail.com");
    expect(normaliseEmail("  Ke.N.Nedy+Tag@GoogleMail.com ")).toBe("kennedy@gmail.com");
  });

  it("leaves non-Gmail addresses exactly as typed (dots and +tags count there)", () => {
    expect(normaliseEmail("john.doe+news@yahoo.com")).toBe("john.doe+news@yahoo.com");
    expect(normaliseEmail("first.last@outlook.com")).toBe("first.last@outlook.com");
    expect(normaliseEmail("  Aisha+Tag@Example.COM ")).toBe("aisha+tag@example.com");
  });

  it("is total: a string without @ comes back trimmed and lowercased", () => {
    expect(normaliseEmail("  NotAnEmail ")).toBe("notanemail");
    expect(normaliseEmail("")).toBe("");
  });
});

describe("findUserByEmail", () => {
  async function store() {
    const mod = await import("./prisma");
    return mod.prisma!;
  }

  function seed(email: string, id = "user-1") {
    userStore.users.set(id, { id, email });
  }

  beforeEach(() => {
    userStore.users.clear();
    userStore.failUpdate = false;
    vi.clearAllMocks();
  });

  it("finds the canonical account from a dotted Gmail variant, with no migration", async () => {
    seed("kennedy@gmail.com");
    const found = await findUserByEmail("ke.n.nedy@gmail.com");
    expect(found?.id).toBe("user-1");
    expect(found?.email).toBe("kennedy@gmail.com");
    const db = await store();
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("finds the canonical account from a +tag and a googlemail variant", async () => {
    seed("kennedy@gmail.com");
    expect((await findUserByEmail("kennedy+99@gmail.com"))?.id).toBe("user-1");
    expect((await findUserByEmail("kennedy@googlemail.com"))?.id).toBe("user-1");
  });

  it("finds a pre-fix dotted account via the fallback and migrates its stored email", async () => {
    // The student signs in with the dotted address they
    // registered with: the normalised lookup misses, the raw
    // lookup finds the pre-fix row, and it is migrated.
    seed("ke.n.nedy@gmail.com");
    const found = await findUserByEmail("ke.n.nedy@gmail.com");
    expect(found?.id).toBe("user-1");
    // The returned account already carries the normalised address.
    expect(found?.email).toBe("kennedy@gmail.com");
    // And the stored row was migrated, so the next lookup is direct.
    expect(userStore.users.get("user-1")?.email).toBe("kennedy@gmail.com");
    const db = await store();
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { email: "kennedy@gmail.com" },
    });
    expect((await findUserByEmail("kennedy@gmail.com"))?.id).toBe("user-1");
    expect(db.user.update).toHaveBeenCalledTimes(1);
  });

  it("returns null for an unknown email, with no migration attempt", async () => {
    expect(await findUserByEmail("ghost@gmail.com")).toBeNull();
    const db = await store();
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("does a single lookup for a non-Gmail address (raw and normalised are the same)", async () => {
    seed("john.doe@yahoo.com");
    const found = await findUserByEmail("john.doe@yahoo.com");
    expect(found?.id).toBe("user-1");
    const db = await store();
    expect(db.user.findUnique).toHaveBeenCalledTimes(1);
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("returns the legacy account as-is when the migration update fails", async () => {
    // Another account already owns the normalised address — the
    // duplicate is left alone for a human decision, not merged.
    seed("ke.n.nedy@gmail.com");
    userStore.failUpdate = true;
    const found = await findUserByEmail("ke.n.nedy@gmail.com");
    expect(found?.id).toBe("user-1");
    expect(found?.email).toBe("ke.n.nedy@gmail.com");
    expect(userStore.users.get("user-1")?.email).toBe("ke.n.nedy@gmail.com");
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
