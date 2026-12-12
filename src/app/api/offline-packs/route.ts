import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { claimOfflineMockGroup, getActiveSubscription, getQuestionBatch, releaseOfflineMockDownload } from "@/lib/subscription";
import { PRACTICE_SUBJECTS, practiceSubjectBySlug, type SubjectSlug } from "@/lib/jamb";
import { loadQuestionBank } from "@/lib/questions";
import { loadSubjectTopics } from "@/lib/questionLookup.server";
import {
  estimatePackBytes,
  formatPackSize,
  freeRotationSubject,
  freeRotationTopic,
  MAX_LIVE_PACKS_FREE,
  MAX_LIVE_PACKS_SUBSCRIBER,
  PACK_MAX_BYTES,
  parsePackRequest,
  selectFullMockQuestions,
  selectPackQuestions,
  subscriberPackExpiry,
  watWeekKey,
  type OfflinePack,
  type PackManifest,
} from "@/lib/offlinePack";
import { manifestHash, offlinePacksConfigured, signManifest } from "@/lib/offlinePack.server";

/**
 * Offline packs (Phase 3).
 *
 * GET  — what this student may download: subscription state,
 *        live-pack count vs cap, this week's free rotating
 *        pack descriptor, subject list, and (with ?subject=)
 *        that subject's topics for the topic-pack picker.
 *        Sizes are shown before download: the POST response
 *        carries sizeBytes and the page shows it on the pack.
 * POST — issue one pack: small scope only (topic ≤20,
 *        full mock 180, free rotating ≤10), current set
 *        only, signed manifest, expiry = subscription end
 *        + 7 days (free: end of rotation week). No bulk
 *        export exists anywhere in this surface.
 */

const VALID_SUBJECTS = new Set(PRACTICE_SUBJECTS.map((s) => s.slug));

async function livePackCount(userId: string): Promise<number> {
  if (!prisma) return 0;
  // Expired packs free their slot: prune, then recount.
  await prisma.offlinePackDownload.deleteMany({
    where: { userId, expiresAt: { lte: new Date() } },
  });
  return prisma.offlinePackDownload.count({
    where: { userId, expiresAt: { gt: new Date() } },
  });
}

export async function GET(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Account storage is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const sub = await getActiveSubscription(user.id);
  const batch = await getQuestionBatch(user.id);
  const { weekKey, weekIndex, expiresAt } = watWeekKey();
  const freeSubject = freeRotationSubject(weekIndex);
  const freeTopics = await loadSubjectTopics(freeSubject, batch);
  const freeTopic = freeRotationTopic(freeTopics, weekIndex);

  const url = new URL(request.url);
  const subjectParam = url.searchParams.get("subject");
  let topics: string[] | null = null;
  if (subjectParam && VALID_SUBJECTS.has(subjectParam as SubjectSlug)) {
    topics = sub ? await loadSubjectTopics(subjectParam as SubjectSlug, batch) : [];
  }

  return NextResponse.json({
    configured: offlinePacksConfigured(),
    subscribed: sub !== null,
    subscriptionEndsAt: sub?.endsAt.toISOString() ?? null,
    livePacks: await livePackCount(user.id),
    livePackCap: sub ? MAX_LIVE_PACKS_SUBSCRIBER : MAX_LIVE_PACKS_FREE,
    subjects: PRACTICE_SUBJECTS.map((s) => ({ slug: s.slug, name: s.name })),
    mySubjects: ["english", ...user.jambSubjects.filter((x) => x !== "english")].slice(0, 4)
      .map((slug) => ({ slug, name: practiceSubjectBySlug(slug as SubjectSlug)?.name ?? slug })),
    topics,
    freePack: {
      weekKey,
      subject: freeSubject,
      subjectName: practiceSubjectBySlug(freeSubject)?.name ?? freeSubject,
      topic: freeTopic,
      questionCap: 10,
      expiresAt: expiresAt.toISOString(),
    },
  });
}

export async function POST(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Account storage is not set up yet." }, { status: 503 });
  if (!offlinePacksConfigured()) {
    return NextResponse.json(
      { error: "Offline packs are not switched on yet." },
      { status: 503 },
    );
  }
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const body: unknown = await request.json().catch(() => null);
  const parsed = parsePackRequest(body, VALID_SUBJECTS);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const sub = await getActiveSubscription(user.id);
  const isFree = parsed.kind === "free-rotating";
  if (!isFree && !sub) {
    return NextResponse.json(
      { error: "Topic and mock packs are for subscribers. The free rotating pack is open to you." },
      { status: 403 },
    );
  }

  // Recount against the device: packs deleted on the device
  // free their slot, even if the delete happened offline.
  const devicePackIds = (body as { devicePackIds?: unknown })?.devicePackIds;
  if (Array.isArray(devicePackIds) && devicePackIds.every((x) => typeof x === "string")) {
    await prisma.offlinePackDownload.deleteMany({
      where: { userId: user.id, id: { notIn: devicePackIds.slice(0, 50) as string[] } },
    });
  }

  const cap = sub ? MAX_LIVE_PACKS_SUBSCRIBER : MAX_LIVE_PACKS_FREE;
  if ((await livePackCount(user.id)) >= cap) {
    return NextResponse.json(
      {
        error: sub
          ? `You already have ${cap} live packs. Finish or delete one, or wait for one to expire.`
          : "You already have this week's free pack on your account.",
      },
      { status: 409 },
    );
  }

  const batch = await getQuestionBatch(user.id);
  let subject: SubjectSlug;
  let topic: string | null = parsed.topic;
  let expiresAt: Date;
  if (isFree) {
    const week = watWeekKey();
    subject = freeRotationSubject(week.weekIndex);
    topic = freeRotationTopic(await loadSubjectTopics(subject, batch), week.weekIndex);
    expiresAt = week.expiresAt;
    if (!topic) return NextResponse.json({ error: "This week's free pack is not ready." }, { status: 503 });
  } else {
    subject = parsed.subject as SubjectSlug;
    expiresAt = subscriberPackExpiry((sub as NonNullable<typeof sub>).endsAt);
  }

  let questions;
  let mockSubjects: SubjectSlug[] | undefined;
  let packGroup: number | null = null;
  if (parsed.kind === "full-mock") {
    const chosen = [...new Set(user.jambSubjects.filter(
      (x) => x !== "english" && VALID_SUBJECTS.has(x as SubjectSlug)))].slice(0, 3) as SubjectSlug[];
    if (chosen.length < 3) {
      return NextResponse.json(
        { error: "Choose your 3 JAMB subjects in My Account first, then download the full mock." },
        { status: 422 });
    }
    mockSubjects = ["english", ...chosen];
    const banks = await Promise.all(mockSubjects.map(async (slug) => ({
      subject: slug,
      subjectName: practiceSubjectBySlug(slug)?.name ?? slug,
      bank: await loadQuestionBank(slug, batch),
    })));
    // Downloading claims this group and advances the rotation:
    // the next download is the next group, like online mocks.
    packGroup = await claimOfflineMockGroup(user.id);
    questions = selectFullMockQuestions(banks, packGroup, user.id);
    if (questions.length !== 180) {
      await releaseOfflineMockDownload(user.id);
      return NextResponse.json({ error: "The full mock is not ready yet. Please try again later." }, { status: 422 });
    }
  } else {
    const bank = await loadQuestionBank(subject, batch);
    questions = selectPackQuestions(bank, parsed.kind, { topic }, user.id);
  }
  if (questions.length === 0) {
    return NextResponse.json(
      { error: "No offline questions in that scope (diagram questions stay online)." },
      { status: 422 },
    );
  }

  const manifest: PackManifest = {
    v: 1,
    packId: randomUUID(),
    userId: user.id,
    kind: parsed.kind,
    subject,
    ...(mockSubjects ? { subjects: mockSubjects } : {}),
    batch,
    topic,
    group: packGroup,
    questionIds: questions.map((q) => q.id),
    issuedAt: new Date().toISOString(),
    expiresAt: expiresAt.toISOString(),
  };
  const signature = signManifest(manifest);
  if (!signature) {
    if (parsed.kind === "full-mock") await releaseOfflineMockDownload(user.id);
    return NextResponse.json({ error: "Offline packs are not switched on yet." }, { status: 503 });
  }

  const subjectName = practiceSubjectBySlug(subject)?.name ?? subject;
  const title = isFree
    ? `Free pack: ${subjectName} — ${topic}`
    : parsed.kind === "topic"
      ? `${subjectName} — ${topic}`
      : `Full mock — English + ${(mockSubjects ?? []).slice(1).map((x) => practiceSubjectBySlug(x)?.name ?? x).join(", ")}`;

  const unsigned = { manifest, signature, title, questions };
  const sizeBytes = estimatePackBytes(unsigned);
  if (sizeBytes > PACK_MAX_BYTES) {
    if (parsed.kind === "full-mock") await releaseOfflineMockDownload(user.id);
    return NextResponse.json({ error: "That pack would be too large to download." }, { status: 422 });
  }
  const pack: OfflinePack = { ...unsigned, sizeBytes };

  try {
    await prisma.offlinePackDownload.create({
      data: {
        id: manifest.packId,
        userId: user.id,
        kind: manifest.kind,
        subject,
        batch,
        topic,
        group: packGroup,
        questionIds: manifest.questionIds,
        questionCount: questions.length,
        sizeBytes,
        manifestHash: manifestHash(manifest),
        expiresAt,
      },
    });
  } catch {
    if (parsed.kind === "full-mock") await releaseOfflineMockDownload(user.id);
    return NextResponse.json({ error: "That pack could not be issued. Please try again." }, { status: 503 });
  }

  return NextResponse.json({ pack, sizeLabel: formatPackSize(sizeBytes) });
}

/** DELETE — a pack deleted on the device frees its slot. */
export async function DELETE(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Account storage is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body: unknown = await request.json().catch(() => null);
  const packId = (body as { packId?: unknown })?.packId;
  if (typeof packId !== "string" || !packId) {
    return NextResponse.json({ error: "Missing pack id." }, { status: 400 });
  }
  await prisma.offlinePackDownload.deleteMany({ where: { id: packId, userId: user.id } });
  return NextResponse.json({ livePacks: await livePackCount(user.id) });
}
