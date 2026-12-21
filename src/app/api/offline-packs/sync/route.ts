import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { loadQuestionBank } from "@/lib/questions";
import { parsePackSync } from "@/lib/offlinePack";
import { manifestHash, parseManifest, verifyManifest } from "@/lib/offlinePack.server";

/**
 * POST /api/offline-packs/sync — queued offline answers come
 * home. The manifest signature, account binding and expiry
 * are all re-verified here (the device check is only a
 * convenience), answers must belong to the pack, and the
 * score is computed from the bank — a client-sent score is
 * never read. Idempotent on clientAttemptId: a retried sync
 * returns the stored result instead of double-counting.
 */
export async function POST(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Account storage is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Send the queued answers." }, { status: 400 });
  }
  const b = body as Record<string, unknown>;
  const manifest = parseManifest(b.manifest);
  if (!manifest || !verifyManifest(manifest, b.signature)) {
    return NextResponse.json({ error: "This pack cannot be verified." }, { status: 403 });
  }
  if (manifest.userId !== user.id) {
    return NextResponse.json({ error: "This pack belongs to a different account." }, { status: 403 });
  }
  const download = await prisma.offlinePackDownload.findUnique({ where: { id: manifest.packId } });
  if (!download || download.userId !== user.id || download.manifestHash !== manifestHash(manifest)) {
    return NextResponse.json({ error: "This pack cannot be verified." }, { status: 403 });
  }

  const parsed = parsePackSync(body, manifest);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const existing = await prisma.offlinePackAttempt.findUnique({
    where: { userId_clientAttemptId: { userId: user.id, clientAttemptId: parsed.clientAttemptId } },
  });
  if (existing) {
    return NextResponse.json({
      synced: true,
      duplicate: true,
      correct: existing.correct,
      total: existing.total,
    });
  }

  const bank = await loadQuestionBank(manifest.subject, manifest.batch);
  const byId = new Map(bank.map((q) => [q.id, q]));
  let correct = 0;
  for (const answer of parsed.answers) {
    const q = byId.get(answer.questionId);
    if (q && answer.chosen === q.answer) correct++;
  }
  const total = manifest.questionIds.length;

  try {
    await prisma.offlinePackAttempt.create({
      data: {
        userId: user.id,
        packDownloadId: manifest.packId,
        clientAttemptId: parsed.clientAttemptId,
        answers: parsed.answers as unknown as object,
        correct,
        total,
        answeredAt: parsed.answeredAt,
      },
    });
  } catch (error) {
    // Two syncs of the same queued attempt can race (auto-sync
    // plus a manual retry): both pass the check above, one
    // insert wins, the other hits the (userId, clientAttemptId)
    // unique constraint (Prisma P2002). That loser is not an
    // error — the attempt is already synced, so return the
    // stored result exactly like the duplicate check above.
    if ((error as { code?: unknown })?.code !== "P2002") throw error;
    const stored = await prisma.offlinePackAttempt.findUnique({
      where: { userId_clientAttemptId: { userId: user.id, clientAttemptId: parsed.clientAttemptId } },
    });
    if (!stored) throw error;
    return NextResponse.json({
      synced: true,
      duplicate: true,
      correct: stored.correct,
      total: stored.total,
    });
  }

  return NextResponse.json({ synced: true, duplicate: false, correct, total });
}
