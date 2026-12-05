import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  clearLimit,
  isBlocked,
  recordHit,
  retryAfterMessage,
  ATTEMPTS_IP_RULE,
  ATTEMPTS_USER_RULE,
  SIGNIN_ACCOUNT_RULE,
  clientIp,
} from "./rateLimit";

/**
 * The rate-limit table, in memory: the real functions run
 * against this store, so the window / cap / block logic is
 * tested, not mocked away.
 */
type Row = {
  key: string;
  count: number;
  windowStart: Date;
  blockedUntil: Date | null;
};

const store = new Map<string, Row>();

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  upsert: vi.fn(),
  update: vi.fn(),
  deleteMany: vi.fn(),
}));

vi.mock("./prisma", () => ({
  prisma: {
    authRateLimit: {
      findUnique: mocks.findUnique,
      upsert: mocks.upsert,
      update: mocks.update,
      deleteMany: mocks.deleteMany,
    },
  },
}));

function wireStore() {
  mocks.findUnique.mockImplementation(async ({ where: { key } }: { where: { key: string } }) =>
    store.get(key) ? { ...store.get(key)! } : null,
  );
  mocks.upsert.mockImplementation(
    async ({
      where: { key },
      create,
      update,
    }: {
      where: { key: string };
      create: Omit<Row, "key"> & { key: string };
      update: Partial<Row>;
    }) => {
      const row = store.get(key);
      if (row) {
        Object.assign(row, update);
      } else {
        store.set(key, { ...create });
      }
      return { ...store.get(key)! };
    },
  );
  mocks.update.mockImplementation(
    async ({ where: { key }, data }: { where: { key: string }; data: Partial<Row> }) => {
      const row = store.get(key);
      if (!row) throw new Error("not found");
      Object.assign(row, data);
      return { ...row };
    },
  );
  mocks.deleteMany.mockImplementation(async ({ where: { key } }: { where: { key: string } }) => {
    const deleted = store.delete(key);
    return { count: deleted ? 1 : 0 };
  });
}

const MINUTE = 60 * 1000;

describe("rate limiting", () => {
  beforeEach(() => {
    store.clear();
    vi.clearAllMocks();
    wireStore();
  });

  it("a fresh key is not blocked", async () => {
    const now = new Date("2026-12-03T12:00:00.000Z");
    expect(await isBlocked("signin:account:a@example.com", now)).toEqual({
      blocked: false,
      retryAfterSeconds: 0,
    });
  });

  it("5 failures in 15 minutes block the key, and the block expires", async () => {
    const start = new Date("2026-12-03T12:00:00.000Z");
    const key = "signin:account:a@example.com";
    for (let i = 0; i < 4; i += 1) {
      const hit = await recordHit(key, SIGNIN_ACCOUNT_RULE, new Date(start.getTime() + i * 1000));
      expect(hit.blocked).toBe(false);
    }
    const fifth = await recordHit(key, SIGNIN_ACCOUNT_RULE, new Date(start.getTime() + 5000));
    expect(fifth.blocked).toBe(true);
    expect(fifth.retryAfterSeconds).toBe(15 * 60);

    const blocked = await isBlocked(key, new Date(start.getTime() + 10 * 1000));
    expect(blocked.blocked).toBe(true);
    expect(blocked.retryAfterSeconds).toBeLessThanOrEqual(15 * 60);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(14 * 60);

    // After the block (and the window) expires, the key is free again.
    expect(await isBlocked(key, new Date(start.getTime() + 16 * 60 * 1000))).toEqual({
      blocked: false,
      retryAfterSeconds: 0,
    });
    const after = await recordHit(key, SIGNIN_ACCOUNT_RULE, new Date(start.getTime() + 16 * 60 * 1000));
    expect(after.blocked).toBe(false);
    expect(store.get(key)?.count).toBe(1);
  });

  it("hits outside the window start a fresh count", async () => {
    const key = "signin:ip:1.2.3.4";
    const start = new Date("2026-12-03T12:00:00.000Z");
    await recordHit(key, SIGNIN_ACCOUNT_RULE, start);
    await recordHit(key, SIGNIN_ACCOUNT_RULE, new Date(start.getTime() + 1000));
    // 20 minutes later — past the 15-minute window — the count restarts.
    const later = await recordHit(
      key,
      SIGNIN_ACCOUNT_RULE,
      new Date(start.getTime() + 20 * MINUTE),
    );
    expect(later.blocked).toBe(false);
    expect(store.get(key)?.count).toBe(1);
  });

  it("clearLimit removes the counter", async () => {
    const key = "signin:account:a@example.com";
    const start = new Date("2026-12-03T12:00:00.000Z");
    for (let i = 0; i < 5; i += 1) {
      await recordHit(key, SIGNIN_ACCOUNT_RULE, new Date(start.getTime() + i * 1000));
    }
    expect((await isBlocked(key, start)).blocked).toBe(true);
    await clearLimit(key);
    expect(await isBlocked(key, start)).toEqual({ blocked: false, retryAfterSeconds: 0 });
  });

  it("retryAfterMessage rounds up to whole minutes", () => {
    expect(retryAfterMessage(30)).toBe("Try again in a minute.");
    expect(retryAfterMessage(60)).toBe("Try again in a minute.");
    expect(retryAfterMessage(61)).toBe("Try again in 2 minutes.");
    expect(retryAfterMessage(900)).toBe("Try again in 15 minutes.");
  });

  it("the attempts rules cap scoring per account and per address", async () => {
    const start = new Date("2026-12-03T12:00:00.000Z");
    const userKey = "attempts:user:user-1";
    for (let i = 0; i < 29; i += 1) {
      const hit = await recordHit(userKey, ATTEMPTS_USER_RULE, new Date(start.getTime() + i * 1000));
      expect(hit.blocked).toBe(false);
    }
    const thirtieth = await recordHit(
      userKey,
      ATTEMPTS_USER_RULE,
      new Date(start.getTime() + 30000),
    );
    expect(thirtieth.blocked).toBe(true);
    expect((await isBlocked(userKey, new Date(start.getTime() + 31000))).blocked).toBe(true);
    // The address cap is higher — a classroom behind one
    // connection scores a mock each — but it is still a cap.
    expect(ATTEMPTS_IP_RULE.max).toBe(120);
  });

  it("clientIp reads the LAST x-forwarded-for entry — the first can be forged", () => {
    // Vercel appends the real client IP at the end, so the first
    // entry is one the caller can put there themselves.
    const req = new Request("https://example.com", {
      headers: { "x-forwarded-for": "203.0.113.7, 198.51.100.2", "x-real-ip": "198.51.100.2" },
    });
    expect(clientIp(req)).toBe("198.51.100.2");
    const req2 = new Request("https://example.com", { headers: { "x-real-ip": "198.51.100.3" } });
    expect(clientIp(req2)).toBe("198.51.100.3");
  });

  it("clientIp never shares one key between header-less requests", () => {
    // With no address to limit by, each request gets its own
    // key — otherwise one abuser could block every request
    // that arrives without headers.
    const a = clientIp(new Request("https://example.com"));
    const b = clientIp(new Request("https://example.com"));
    expect(a).toMatch(/^unknown-[0-9a-f]{16}$/);
    expect(b).toMatch(/^unknown-[0-9a-f]{16}$/);
    expect(a).not.toBe(b);
  });
});
