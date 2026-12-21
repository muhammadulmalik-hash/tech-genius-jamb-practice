import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

/**
 * Double-sync must be idempotent: the same queued offline
 * attempt synced twice — sequentially (a retry) or at the
 * same moment (auto-sync racing a manual retry) — stores one
 * row and answers both times with the stored result. The
 * concurrent case used to throw Prisma P2002 on the
 * (userId, clientAttemptId) unique constraint and 500
 * (Sentry TECH-GENIUS-JAMB-PRACTICE-K, 2026-12-21).
 */

const mocks = vi.hoisted(() => {
  const store = new Map<string, { correct: number; total: number }>();
  return {
    store,
    downloadFindUnique: vi.fn(async () => ({
      id: "pack-1",
      userId: "user-1",
      manifestHash: "hash-1",
    })),
    attemptFindUnique: vi.fn(
      async ({ where }: { where: { userId_clientAttemptId: { userId: string; clientAttemptId: string } } }) => {
        const key = `${where.userId_clientAttemptId.userId}:${where.userId_clientAttemptId.clientAttemptId}`;
        return store.get(key) ?? null;
      },
    ),
    attemptCreate: vi.fn(
      async ({ data }: { data: { userId: string; clientAttemptId: string; correct: number; total: number } }) => {
        // Yield so two concurrent syncs both pass the
        // duplicate check before either inserts, like the
        // real race against the database.
        await new Promise((resolve) => setTimeout(resolve, 5));
        const key = `${data.userId}:${data.clientAttemptId}`;
        if (store.has(key)) {
          throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
        }
        const row = { correct: data.correct, total: data.total };
        store.set(key, row);
        return row;
      },
    ),
  };
});

vi.mock("@/lib/prisma", () => ({
  prisma: {
    offlinePackDownload: { findUnique: mocks.downloadFindUnique },
    offlinePackAttempt: {
      findUnique: mocks.attemptFindUnique,
      create: mocks.attemptCreate,
    },
  },
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: vi.fn(async () => ({ id: "user-1" })),
}));

vi.mock("@/lib/questions", () => ({
  loadQuestionBank: vi.fn(async () => [
    { id: "q1", answer: "A" },
    { id: "q2", answer: "B" },
  ]),
}));

vi.mock("@/lib/offlinePack", () => ({
  parsePackSync: vi.fn(() => ({
    ok: true,
    clientAttemptId: "attempt-1234",
    answeredAt: new Date("2026-12-21T00:30:00Z"),
    answers: [
      { questionId: "q1", chosen: "A" },
      { questionId: "q2", chosen: "C" },
    ],
  })),
}));

vi.mock("@/lib/offlinePack.server", () => ({
  parseManifest: vi.fn(() => ({
    packId: "pack-1",
    userId: "user-1",
    subject: "english",
    batch: 1,
    questionIds: ["q1", "q2"],
  })),
  verifyManifest: vi.fn(() => true),
  manifestHash: vi.fn(() => "hash-1"),
}));

function syncRequest(): Request {
  return new Request("http://localhost/api/offline-packs/sync", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ manifest: {}, signature: "sig", clientAttemptId: "attempt-1234" }),
  });
}

beforeEach(() => {
  mocks.store.clear();
  mocks.attemptCreate.mockClear();
  mocks.attemptFindUnique.mockClear();
});

describe("POST /api/offline-packs/sync double-sync", () => {
  it("syncs once, then a sequential retry returns duplicate with the stored result", async () => {
    const first = await POST(syncRequest());
    expect(first.status).toBe(200);
    await expect(first.json()).resolves.toEqual({
      synced: true,
      duplicate: false,
      correct: 1,
      total: 2,
    });

    const retry = await POST(syncRequest());
    expect(retry.status).toBe(200);
    await expect(retry.json()).resolves.toEqual({
      synced: true,
      duplicate: true,
      correct: 1,
      total: 2,
    });
    expect(mocks.store.size).toBe(1);
    expect(mocks.attemptCreate).toHaveBeenCalledTimes(1);
  });

  it("two concurrent syncs both succeed, one stored row, loser reported as duplicate", async () => {
    const [a, b] = await Promise.all([POST(syncRequest()), POST(syncRequest())]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    const bodies = [await a.json(), await b.json()];
    expect(bodies).toContainEqual({ synced: true, duplicate: false, correct: 1, total: 2 });
    expect(bodies).toContainEqual({ synced: true, duplicate: true, correct: 1, total: 2 });
    expect(mocks.store.size).toBe(1);
  });
});
