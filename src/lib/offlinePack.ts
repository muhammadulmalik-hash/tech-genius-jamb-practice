/**
 * Offline packs — pure rules (Phase 3, strategy 2.1 / 3.5).
 *
 * A pack is a SMALL, account-bound, expiring slice of the bank
 * downloaded to the student's device — never the warehouse:
 *
 * - Subscriber: a topic pack (≤20 questions) or one mock
 *   subject-section pack (≤40 questions, one group of one
 *   subject). At most MAX_LIVE_PACKS unexpired packs at once,
 *   so packs cannot be walked topic-by-topic into a bank copy
 *   faster than they expire.
 * - Free user: ONE rotating pack, ≤10 questions (the same 10
 *   as the free-answer cap), rotating weekly by subject/topic.
 * - Expiry: subscription end + 7-day grace (NEPA/no-data never
 *   locks a paying student mid-week); free pack expires at the
 *   end of its rotation week. The device auto-deletes expired
 *   packs; the server re-checks expiry at sync.
 * - Questions with diagram images are excluded: pack images
 *   are not embedded in this web/PWA version, and a question
 *   whose diagram cannot load offline is a broken question.
 * - Answers + explanations travel inside the pack (offline
 *   self-marking needs them). That is the accepted, bounded
 *   leak: ≤40 questions, one topic/section, expiring,
 *   account-named in the signed manifest — not a bulk export.
 *
 * Signing lives in ./offlinePack.server (HMAC secret must
 * never reach the browser). The device checks expiry/account
 * for convenience; only the server's signature check at sync
 * is authoritative — a tampered local expiry gains nothing
 * the server will score.
 */

import type { PracticeQuestion, SubjectSlug } from "./jamb";

export const FREE_PACK_QUESTION_CAP = 10;
export const TOPIC_PACK_QUESTION_CAP = 20;
export const MOCK_SECTION_PACK_QUESTION_CAP = 40;
export const MAX_LIVE_PACKS_SUBSCRIBER = 5;
export const MAX_LIVE_PACKS_FREE = 1;
export const PACK_GRACE_DAYS = 7;
/** Hard byte ceiling whatever the questions: packs stay light. */
export const PACK_MAX_BYTES = 512 * 1024;

export type PackKind = "topic" | "mock-section" | "free-rotating" | "full-mock";
export const FULL_MOCK_QUESTION_CAP = 180;

export interface PackManifest {
  v: 1;
  packId: string;
  userId: string;
  kind: PackKind;
  subject: SubjectSlug;
  subjects?: SubjectSlug[];
  batch: number;
  topic: string | null;
  group: number | null;
  questionIds: string[];
  issuedAt: string;
  expiresAt: string;
}

export interface PackQuestion {
  id: string;
  subject?: SubjectSlug;
  subjectName?: string;
  image?: string;
  topic: string;
  question: string;
  options: [string, string, string, string];
  answer: number;
  explanation?: string;
}

export interface OfflinePack {
  manifest: PackManifest;
  signature: string;
  title: string;
  sizeBytes: number;
  questions: PackQuestion[];
}

export function packQuestionCap(kind: PackKind): number {
  if (kind === "free-rotating") return FREE_PACK_QUESTION_CAP;
  if (kind === "topic") return TOPIC_PACK_QUESTION_CAP;
  if (kind === "full-mock") return FULL_MOCK_QUESTION_CAP;
  return MOCK_SECTION_PACK_QUESTION_CAP;
}

/** Subscriber expiry: subscription end + grace. */
export function subscriberPackExpiry(subscriptionEndsAt: Date): Date {
  return new Date(subscriptionEndsAt.getTime() + PACK_GRACE_DAYS * 24 * 60 * 60 * 1000);
}

/**
 * Deterministic per-account shuffle (seeded), so two students'
 * packs of the same topic are in different orders and a leaked
 * pack is recognisably one account's copy.
 */
export function seededRandom(seedText: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    h ^= seedText.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(items: T[], seedText: string): T[] {
  const rand = seededRandom(seedText);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Pick a pack's questions from a subject bank: scope filter
 * (topic or group), diagram questions excluded, per-account
 * shuffle, capped. Returns [] when the scope has nothing
 * packable — the route refuses rather than issuing an
 * empty or off-scope pack.
 */
export function selectPackQuestions(
  bank: PracticeQuestion[],
  kind: PackKind,
  scope: { topic?: string | null; group?: number | null },
  userId: string,
): PackQuestion[] {
  const scoped = bank.filter((q) => {
    if (q.image) return false;
    if (kind === "topic" || kind === "free-rotating") return q.topic === scope.topic;
    return q.group === scope.group;
  });
  const picked = seededShuffle(scoped, `${userId}:${kind}:${scope.topic ?? scope.group ?? ""}`)
    .slice(0, packQuestionCap(kind));
  return picked.map((q) => ({
    id: q.id,
    topic: q.topic,
    question: q.question,
    options: q.options,
    answer: q.answer,
    ...(q.explanation ? { explanation: q.explanation } : {}),
  }));
}

export function estimatePackBytes(pack: Omit<OfflinePack, "sizeBytes">): number {
  return new TextEncoder().encode(JSON.stringify(pack)).length;
}

export function formatPackSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Device-side convenience check (server re-verifies at sync). */
export function isPackUsable(pack: OfflinePack, userId: string, now = new Date()): boolean {
  return pack.manifest.userId === userId && new Date(pack.manifest.expiresAt) > now;
}

/**
 * The free rotating pack for a given week: subject cycles
 * through a short high-demand list, topic cycles through that
 * subject's topics. Pure given the topic list; the week key
 * is the Monday (WAT) of the current week, so every free
 * student is offered the same pack that week and it expires
 * when the week turns.
 */
export const FREE_ROTATION_SUBJECTS: SubjectSlug[] = [
  "english",
  "biology",
  "mathematics",
  "chemistry",
  "physics",
  "economics",
  "government",
  "literature",
];

const WAT_OFFSET_MS = 60 * 60 * 1000; // Africa/Lagos = UTC+1, no DST.

export function watWeekKey(now = new Date()): { weekKey: string; weekIndex: number; expiresAt: Date } {
  const wat = new Date(now.getTime() + WAT_OFFSET_MS);
  const day = wat.getUTCDay(); // 0 Sun .. 6 Sat, in WAT wall time
  const sinceMonday = (day + 6) % 7;
  const mondayWat = Date.UTC(wat.getUTCFullYear(), wat.getUTCMonth(), wat.getUTCDate() - sinceMonday);
  const weekIndex = Math.floor(mondayWat / (7 * 24 * 60 * 60 * 1000));
  const monday = new Date(mondayWat);
  const weekKey = monday.toISOString().slice(0, 10);
  // Expiry: next Monday 00:00 WAT = mondayWat + 7d - offset, in UTC.
  const expiresAt = new Date(mondayWat + 7 * 24 * 60 * 60 * 1000 - WAT_OFFSET_MS);
  return { weekKey, weekIndex, expiresAt };
}

export function freeRotationSubject(weekIndex: number): SubjectSlug {
  const n = FREE_ROTATION_SUBJECTS.length;
  return FREE_ROTATION_SUBJECTS[((weekIndex % n) + n) % n];
}

export function freeRotationTopic(topics: string[], weekIndex: number): string | null {
  if (topics.length === 0) return null;
  const sorted = [...topics].sort((a, b) => a.localeCompare(b));
  return sorted[((weekIndex % sorted.length) + sorted.length) % sorted.length];
}

/** Validate a pack-download request body. */
export type PackRequest =
  | { ok: true; kind: PackKind; subject: SubjectSlug | null; topic: string | null; group: number | null }
  | { ok: false; error: string };

export function parsePackRequest(body: unknown, validSubjects: Set<string>): PackRequest {
  if (!body || typeof body !== "object") return { ok: false, error: "Send a pack request." };
  const b = body as Record<string, unknown>;
  const kind = b.kind;
  if (kind === "free-rotating") {
    // Subject/topic are server-chosen by the rotation — a
    // free user cannot name their own scope.
    return { ok: true, kind, subject: null, topic: null, group: null };
  }
  if (kind === "full-mock") {
    if (!Number.isInteger(b.group) || (b.group as number) < 1 || (b.group as number) > 7) {
      return { ok: false, error: "Choose a mock group from 1 to 7." };
    }
    return { ok: true, kind, subject: "english", topic: null, group: b.group as number };
  }
  if (kind !== "topic" && kind !== "mock-section") {
    return { ok: false, error: "Choose a topic pack or a mock-section pack." };
  }
  if (typeof b.subject !== "string" || !validSubjects.has(b.subject)) {
    return { ok: false, error: "Choose a subject." };
  }
  if (kind === "topic") {
    if (typeof b.topic !== "string" || !b.topic.trim() || b.topic.length > 120) {
      return { ok: false, error: "Choose a topic." };
    }
    return { ok: true, kind, subject: b.subject as SubjectSlug, topic: b.topic.trim(), group: null };
  }
  if (!Number.isInteger(b.group) || (b.group as number) < 1 || (b.group as number) > 7) {
    return { ok: false, error: "Choose a mock group from 1 to 7." };
  }
  return { ok: true, kind, subject: b.subject as SubjectSlug, topic: null, group: b.group as number };
}

/**
 * Validate a queued-answer sync payload against the manifest:
 * every answer must name a question IN the pack, chosen is a
 * real option index or null, no duplicates, and the attempt
 * must have been answered before the pack expired (sync may
 * arrive later — data returning late is the whole point —
 * but not more than the grace window after expiry).
 */
export interface PackSyncAnswer { questionId: string; chosen: number | null }
export type PackSyncParse =
  | { ok: true; clientAttemptId: string; answeredAt: Date; answers: PackSyncAnswer[] }
  | { ok: false; error: string };

export function parsePackSync(body: unknown, manifest: PackManifest, now = new Date()): PackSyncParse {
  if (!body || typeof body !== "object") return { ok: false, error: "Send the queued answers." };
  const b = body as Record<string, unknown>;
  if (typeof b.clientAttemptId !== "string" || b.clientAttemptId.length < 8 || b.clientAttemptId.length > 80) {
    return { ok: false, error: "Missing attempt id." };
  }
  const answeredAt = typeof b.answeredAt === "string" ? new Date(b.answeredAt) : new Date(NaN);
  if (Number.isNaN(answeredAt.getTime())) return { ok: false, error: "Missing answered time." };
  const expiresAt = new Date(manifest.expiresAt);
  if (answeredAt > expiresAt) return { ok: false, error: "This pack had already expired when it was answered." };
  if (now.getTime() > expiresAt.getTime() + PACK_GRACE_DAYS * 24 * 60 * 60 * 1000) {
    return { ok: false, error: "This pack is too old to sync now." };
  }
  if (!Array.isArray(b.answers) || b.answers.length === 0 || b.answers.length > manifest.questionIds.length) {
    return { ok: false, error: "Answers do not match this pack." };
  }
  const allowed = new Set(manifest.questionIds);
  const seen = new Set<string>();
  const answers: PackSyncAnswer[] = [];
  for (const raw of b.answers) {
    if (!raw || typeof raw !== "object") return { ok: false, error: "Answers do not match this pack." };
    const a = raw as Record<string, unknown>;
    if (typeof a.questionId !== "string" || !allowed.has(a.questionId) || seen.has(a.questionId)) {
      return { ok: false, error: "Answers do not match this pack." };
    }
    if (a.chosen !== null && (!Number.isInteger(a.chosen) || (a.chosen as number) < 0 || (a.chosen as number) > 3)) {
      return { ok: false, error: "Answers do not match this pack." };
    }
    seen.add(a.questionId);
    answers.push({ questionId: a.questionId, chosen: a.chosen as number | null });
  }
  return { ok: true, clientAttemptId: b.clientAttemptId, answeredAt, answers };
}

/** Full mock session: English 60 + the student's 3 subjects x40 = 180, one group, shuffled within subject. */
export function selectFullMockQuestions(
  banks: { subject: SubjectSlug; subjectName: string; bank: PracticeQuestion[] }[],
  group: number,
  userId: string,
): PackQuestion[] {
  const out: PackQuestion[] = [];
  for (const { subject, subjectName, bank } of banks) {
    const cap = subject === "english" ? 60 : 40;
    const scoped = bank.filter((q) => q.group === group);
    const picked = seededShuffle(scoped, `${userId}:full-mock:${subject}:${group}`).slice(0, cap);
    for (const q of picked) out.push({
      id: q.id, subject, subjectName, topic: q.topic, question: q.question,
      options: q.options, answer: q.answer,
      ...(q.explanation ? { explanation: q.explanation } : {}),
      ...(q.image ? { image: q.image } : {}),
    });
  }
  return out;
}
