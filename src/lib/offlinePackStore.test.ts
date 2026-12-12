import { describe, expect, it } from "vitest";
import {
  deletePack,
  listPacks,
  listQueuedAttempts,
  queueAttempt,
  removeQueuedAttempt,
  savePack,
  type PackStorage,
} from "./offlinePackStore";
import type { OfflinePack } from "./offlinePack";

function memoryStorage(): PackStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

function pack(packId: string, userId: string, expiresAt: string): OfflinePack {
  return {
    manifest: {
      v: 1, packId, userId, kind: "topic", subject: "biology", batch: 1,
      topic: "Ecology", group: null, questionIds: ["bio-1"],
      issuedAt: "2026-12-12T00:00:00Z", expiresAt,
    },
    signature: "sig",
    title: "Biology — Ecology",
    sizeBytes: 1234,
    questions: [{ id: "bio-1", topic: "Ecology", question: "Q?", options: ["a", "b", "c", "d"], answer: 0 }],
  };
}

describe("offline pack device store", () => {
  it("saves, lists only this account's packs, and deletes", () => {
    const storage = memoryStorage();
    savePack(pack("p1", "u1", "2027-01-01T00:00:00Z"), storage);
    savePack(pack("p2", "u2", "2027-01-01T00:00:00Z"), storage);
    const now = new Date("2026-12-12T00:00:00Z");
    expect(listPacks("u1", now, storage).map((p) => p.manifest.packId)).toEqual(["p1"]);
    deletePack("p1", storage);
    expect(listPacks("u1", now, storage)).toEqual([]);
  });

  it("auto-deletes expired packs on read", () => {
    const storage = memoryStorage();
    savePack(pack("old", "u1", "2026-12-01T00:00:00Z"), storage);
    savePack(pack("live", "u1", "2027-01-01T00:00:00Z"), storage);
    const now = new Date("2026-12-12T00:00:00Z");
    expect(listPacks("u1", now, storage).map((p) => p.manifest.packId)).toEqual(["live"]);
    // Pruned from storage too, not just hidden.
    expect(storage.getItem("tg-offline-packs-v1")).not.toContain("old");
  });

  it("queues attempts once and removes them after sync", () => {
    const storage = memoryStorage();
    const attempt = {
      clientAttemptId: "attempt-1",
      packId: "p1",
      manifest: pack("p1", "u1", "2027-01-01T00:00:00Z").manifest,
      signature: "sig",
      answeredAt: "2026-12-12T00:00:00Z",
      answers: [{ questionId: "bio-1", chosen: 0 }],
    };
    queueAttempt(attempt, storage);
    queueAttempt(attempt, storage);
    expect(listQueuedAttempts(storage)).toHaveLength(1);
    removeQueuedAttempt("attempt-1", storage);
    expect(listQueuedAttempts(storage)).toEqual([]);
  });
});
