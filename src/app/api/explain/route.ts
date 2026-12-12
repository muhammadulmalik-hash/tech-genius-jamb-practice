import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getQuestionBatch, hasActiveSubscription } from "@/lib/subscription";
import { PRACTICE_SUBJECTS, type SubjectSlug } from "@/lib/jamb";
import { findQuestion } from "@/lib/questionLookup.server";
import {
  buildGroundedExplanation,
  explanationMonthKey,
  explanationSourceFingerprint,
  fairUse,
  type ExplanationStyle,
  type GroundedExplanation,
} from "@/lib/groundedExplanation";

/**
 * Explain this question (Phase 3) — grounded and cached,
 * NO live AI call and no paid spend.
 *
 * GET  — the fair-use counter ("used / 200 this month"),
 *        shown before the student ever taps Explain.
 * POST — { subject, questionId, style? } for a question in
 *        the student's CURRENT set, subscribers only (an
 *        explanation names the verified answer, so it is
 *        part of what the subscription buys; restricting to
 *        the current set stops it becoming a key-extraction
 *        route into next month's set). Served from
 *        ExplanationCache when the source fingerprint still
 *        matches; otherwise built by template from the
 *        verified answer + existing explanation and cached.
 *        Counts against the monthly fair-use limit either
 *        way — generous, transparent, never a surprise wall
 *        mid-question because the counter is always visible.
 */

const VALID_SUBJECTS = new Set(PRACTICE_SUBJECTS.map((s) => s.slug));

async function usageFor(userId: string): Promise<number> {
  if (!prisma) return 0;
  const row = await prisma.explanationUsage.findUnique({
    where: { userId_monthKey: { userId, monthKey: explanationMonthKey() } },
  });
  return row?.count ?? 0;
}

export async function GET() {
  if (!prisma) return NextResponse.json({ error: "Account storage is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const subscribed = await hasActiveSubscription(user.id);
  return NextResponse.json({ subscribed, fairUse: fairUse(await usageFor(user.id)) });
}

export async function POST(request: Request) {
  if (!prisma) return NextResponse.json({ error: "Account storage is not set up yet." }, { status: 503 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Name the question to explain." }, { status: 400 });
  }
  const b = body as Record<string, unknown>;
  if (typeof b.subject !== "string" || !VALID_SUBJECTS.has(b.subject as SubjectSlug)) {
    return NextResponse.json({ error: "Unknown subject." }, { status: 400 });
  }
  if (typeof b.questionId !== "string" || !b.questionId) {
    return NextResponse.json({ error: "Name the question to explain." }, { status: 400 });
  }
  const style: ExplanationStyle = b.style === "simple" ? "simple" : "standard";

  if (!(await hasActiveSubscription(user.id))) {
    return NextResponse.json(
      {
        error: "Explanations are part of the subscription.",
        fairUse: fairUse(await usageFor(user.id)),
      },
      { status: 403 },
    );
  }

  const used = await usageFor(user.id);
  if (fairUse(used).remaining <= 0) {
    return NextResponse.json(
      { error: "You have used this month's explanations. They reset next month.", fairUse: fairUse(used) },
      { status: 429 },
    );
  }

  const batch = await getQuestionBatch(user.id);
  const entry = await findQuestion(b.subject as SubjectSlug, batch, b.questionId);
  if (!entry) {
    return NextResponse.json({ error: "That question is not in your current set." }, { status: 404 });
  }

  const fingerprint = explanationSourceFingerprint(entry.question);
  const cached = await prisma.explanationCache.findUnique({
    where: {
      subject_batch_questionId_style: {
        subject: b.subject,
        batch,
        questionId: b.questionId,
        style,
      },
    },
  });

  let explanation: GroundedExplanation;
  let fromCache = false;
  if (cached && cached.sourceHash === fingerprint) {
    explanation = cached.body as unknown as GroundedExplanation;
    fromCache = true;
  } else {
    explanation = buildGroundedExplanation(entry.question, style);
    await prisma.explanationCache.upsert({
      where: {
        subject_batch_questionId_style: {
          subject: b.subject,
          batch,
          questionId: b.questionId,
          style,
        },
      },
      create: {
        subject: b.subject,
        batch,
        questionId: b.questionId,
        style,
        sourceHash: fingerprint,
        body: explanation as unknown as object,
      },
      update: { sourceHash: fingerprint, body: explanation as unknown as object },
    });
  }

  const monthKey = explanationMonthKey();
  const usage = await prisma.explanationUsage.upsert({
    where: { userId_monthKey: { userId: user.id, monthKey } },
    create: { userId: user.id, monthKey, count: 1 },
    update: { count: { increment: 1 } },
  });

  return NextResponse.json({ explanation, fromCache, fairUse: fairUse(usage.count) });
}
