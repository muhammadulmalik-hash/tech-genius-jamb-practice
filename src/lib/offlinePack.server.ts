/**
 * Offline-pack manifest signing — SERVER ONLY.
 *
 * The manifest (account, scope, question ids, expiry) is
 * HMAC-SHA256 signed with OFFLINE_PACK_SECRET. The device
 * cannot verify an HMAC (the secret must never ship), so the
 * device-side expiry check is a convenience and THIS check at
 * sync is the authority: a student who edits their local
 * pack's expiry or question list produces a manifest whose
 * signature fails, and nothing is scored.
 *
 * Fail-closed: with no secret configured, no pack is issued
 * and no sync is accepted. Set OFFLINE_PACK_SECRET in Vercel
 * (any long random string) before enabling packs; rotating it
 * invalidates outstanding packs at sync (they still expire
 * on-device as before).
 */

import { createHmac, createHash, timingSafeEqual } from "node:crypto";
import type { PackManifest } from "./offlinePack";

function secret(): string | null {
  const s = process.env.OFFLINE_PACK_SECRET;
  return s && s.length >= 16 ? s : null;
}

export function offlinePacksConfigured(): boolean {
  return secret() !== null;
}

function canonical(manifest: PackManifest): string {
  return JSON.stringify([
    manifest.v,
    manifest.packId,
    manifest.userId,
    manifest.kind,
    manifest.subject,
    manifest.subjects ?? null,
    manifest.batch,
    manifest.topic,
    manifest.group,
    manifest.questionIds,
    manifest.issuedAt,
    manifest.expiresAt,
  ]);
}

export function signManifest(manifest: PackManifest): string | null {
  const s = secret();
  if (!s) return null;
  return createHmac("sha256", s).update(canonical(manifest)).digest("hex");
}

export function verifyManifest(manifest: PackManifest, signature: unknown): boolean {
  const expected = signManifest(manifest);
  if (!expected || typeof signature !== "string") return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function manifestHash(manifest: PackManifest): string {
  return createHash("sha256").update(canonical(manifest)).digest("hex");
}

/** Shape-check an untrusted manifest from a sync payload. */
export function parseManifest(raw: unknown): PackManifest | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  if (m.v !== 1) return null;
  if (typeof m.packId !== "string" || !m.packId) return null;
  if (typeof m.userId !== "string" || !m.userId) return null;
  if (m.kind !== "topic" && m.kind !== "mock-section" && m.kind !== "free-rotating" && m.kind !== "full-mock") return null;
  if (typeof m.subject !== "string" || !m.subject) return null;
  if (!Number.isInteger(m.batch)) return null;
  if (m.topic !== null && typeof m.topic !== "string") return null;
  if (m.group !== null && !Number.isInteger(m.group)) return null;
  if (!Array.isArray(m.questionIds) || m.questionIds.length === 0 || m.questionIds.length > 180) return null;
  if (!m.questionIds.every((id) => typeof id === "string")) return null;
  if (typeof m.issuedAt !== "string" || Number.isNaN(new Date(m.issuedAt).getTime())) return null;
  if (typeof m.expiresAt !== "string" || Number.isNaN(new Date(m.expiresAt).getTime())) return null;
  return m as unknown as PackManifest;
}
