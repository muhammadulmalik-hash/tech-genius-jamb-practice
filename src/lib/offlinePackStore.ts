/**
 * Device-side offline-pack storage (web/PWA version).
 *
 * Packs and the answer queue live in localStorage. That is a
 * deliberate feasibility choice, with known limits:
 * - localStorage is ~5 MB per origin on most phones; a pack
 *   is capped at 512 KB and typically 20–80 KB of text, so a
 *   handful of packs fit — the live-pack cap keeps it that way.
 * - It is NOT encrypted at rest and NOT shared with the
 *   Android APK's storage. The full version (encrypted
 *   storage, background sync, pack images) needs the APK
 *   sign-in fix first — see PHASE3-MANIFEST.txt.
 * - The browser may evict it under storage pressure; packs
 *   are re-downloadable while unexpired, queued answers sync
 *   at the first opportunity to minimise loss.
 *
 * Expired packs are pruned (auto-deleted) on every read, and
 * a pack belonging to a different account (shared phone) is
 * never listed for this account.
 */

import { isPackUsable, type OfflinePack } from "./offlinePack";

export interface QueuedPackAttempt {
  clientAttemptId: string;
  packId: string;
  manifest: OfflinePack["manifest"];
  signature: string;
  answeredAt: string;
  answers: { questionId: string; chosen: number | null }[];
}

export interface PackStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const PACKS_KEY = "tg-offline-packs-v1";
const QUEUE_KEY = "tg-offline-pack-queue-v1";

function defaultStorage(): PackStorage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readJson<T>(storage: PackStorage, key: string, fallback: T): T {
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function savePack(pack: OfflinePack, storage: PackStorage | null = defaultStorage()): boolean {
  if (!storage) return false;
  const packs = readJson<OfflinePack[]>(storage, PACKS_KEY, []).filter(
    (p) => p.manifest.packId !== pack.manifest.packId,
  );
  packs.push(pack);
  try {
    storage.setItem(PACKS_KEY, JSON.stringify(packs));
    return true;
  } catch {
    return false; // storage full — caller tells the student
  }
}

/** This account's unexpired packs; expired ones are deleted. */
export function listPacks(
  userId: string,
  now = new Date(),
  storage: PackStorage | null = defaultStorage(),
): OfflinePack[] {
  if (!storage) return [];
  const all = readJson<OfflinePack[]>(storage, PACKS_KEY, []);
  const live = all.filter((p) => new Date(p.manifest.expiresAt) > now);
  if (live.length !== all.length) {
    try {
      storage.setItem(PACKS_KEY, JSON.stringify(live));
    } catch {
      /* pruning is best-effort */
    }
  }
  return live.filter((p) => isPackUsable(p, userId, now));
}

export function deletePack(packId: string, storage: PackStorage | null = defaultStorage()): void {
  if (!storage) return;
  const packs = readJson<OfflinePack[]>(storage, PACKS_KEY, []).filter(
    (p) => p.manifest.packId !== packId,
  );
  try {
    storage.setItem(PACKS_KEY, JSON.stringify(packs));
  } catch {
    /* ignore */
  }
}

export function queueAttempt(
  attempt: QueuedPackAttempt,
  storage: PackStorage | null = defaultStorage(),
): boolean {
  if (!storage) return false;
  const queue = readJson<QueuedPackAttempt[]>(storage, QUEUE_KEY, []).filter(
    (a) => a.clientAttemptId !== attempt.clientAttemptId,
  );
  queue.push(attempt);
  try {
    storage.setItem(QUEUE_KEY, JSON.stringify(queue));
    return true;
  } catch {
    return false;
  }
}

export function listQueuedAttempts(
  storage: PackStorage | null = defaultStorage(),
): QueuedPackAttempt[] {
  if (!storage) return [];
  return readJson<QueuedPackAttempt[]>(storage, QUEUE_KEY, []);
}

export function removeQueuedAttempt(
  clientAttemptId: string,
  storage: PackStorage | null = defaultStorage(),
): void {
  if (!storage) return;
  const queue = listQueuedAttempts(storage).filter((a) => a.clientAttemptId !== clientAttemptId);
  try {
    storage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    /* ignore */
  }
}
