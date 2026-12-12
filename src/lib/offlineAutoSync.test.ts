import { afterEach, describe, expect, it, vi } from "vitest";
import { syncQueuedAttempts } from "./offlineAutoSync";
import { listQueuedAttempts, queueAttempt } from "./offlinePackStore";

function stubStorage() {
  const map = new Map<string, string>();
  vi.stubGlobal("window", { localStorage: {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  } });
}

const attempt = (id: string) =>
  ({
    clientAttemptId: id,
    packId: "pack-1",
    manifest: {},
    signature: "sig",
    answeredAt: "2026-12-12T00:00:00Z",
    answers: [],
  }) as never;

afterEach(() => vi.unstubAllGlobals());

describe("syncQueuedAttempts (automatic sync)", () => {
  it("sends every queued attempt and clears the queue", async () => {
    stubStorage();
    queueAttempt(attempt("a1"));
    queueAttempt(attempt("a2"));
    const fetchMock = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(syncQueuedAttempts()).resolves.toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(listQueuedAttempts()).toEqual([]);
  });

  it("keeps the queue when still offline", async () => {
    stubStorage();
    queueAttempt(attempt("a1"));
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    await expect(syncQueuedAttempts()).resolves.toBe(0);
    expect(listQueuedAttempts()).toHaveLength(1);
  });

  it("does nothing with an empty queue", async () => {
    stubStorage();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(syncQueuedAttempts()).resolves.toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
