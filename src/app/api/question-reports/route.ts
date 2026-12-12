import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { REPORT_DAILY_LIMIT, validateReportInput } from "@/lib/notebook";
import { findQuestion, resolveQuestionAnyBatch } from "@/lib/questionLookup.server";
import { previewStem } from "@/lib/questionSearch";
import { sendFlagAlertEmail } from "@/lib/adminAlert";

/**
 * POST /api/question-reports {subject, batch?, questionId, reason, note?}
 *
 * Report-a-question: stores the report in the quality queue.
 * It NEVER hides, edits or removes the question — a human
 * reviews the queue against the bank and records the outcome
 * in `status`. Auth required; the question must really exist;
 * one open report per student per question (re-reporting the
 * same question returns the existing report instead of
 * flooding the queue), and a daily cap brakes spam.
 */
export async function POST(request: Request) {
  if (!prisma) {
    return NextResponse.json(
      { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
      { status: 503 },
    );
  }
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = validateReportInput(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const input = parsed.value;

  // Pin the exact question. With a batch, it must exist there.
  // Without one (exam room), resolve across sets; an id that
  // exists in several sets with different stems is stored
  // batch-less with a stem snapshot for the reviewer.
  let batch: number | null = input.batch;
  let stemSnapshot: string | null = null;
  if (input.batch !== null) {
    const entry = await findQuestion(input.subject, input.batch, input.questionId);
    if (!entry) return NextResponse.json({ error: "That question was not found." }, { status: 404 });
    stemSnapshot = previewStem(entry.question.question, 300);
  } else {
    const resolved = await resolveQuestionAnyBatch(input.subject, input.questionId);
    if (resolved === null) {
      return NextResponse.json({ error: "That question was not found." }, { status: 404 });
    }
    if (resolved !== "ambiguous") {
      batch = resolved.batch;
      stemSnapshot = previewStem(resolved.question.question, 300);
    }
  }

  const existing = await prisma.questionReport.findFirst({
    where: {
      userId: user.id,
      subject: input.subject,
      batch,
      questionId: input.questionId,
      status: "open",
    },
    select: { id: true },
  });
  if (existing) {
    return NextResponse.json({ ok: true, id: existing.id, alreadyReported: true });
  }

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const todayCount = await prisma.questionReport.count({
    where: { userId: user.id, createdAt: { gte: since } },
  });
  if (todayCount >= REPORT_DAILY_LIMIT) {
    return NextResponse.json(
      { error: "You have reported many questions today. Thank you — please try again tomorrow." },
      { status: 429 },
    );
  }

  const row = await prisma.questionReport.create({
    data: {
      userId: user.id,
      subject: input.subject,
      batch,
      questionId: input.questionId,
      reason: input.reason,
      note: input.note,
      stemSnapshot,
    },
    select: { id: true },
  });
  // Email the owner about every new flag (best-effort: a mail
  // failure never fails the student's report).
  await sendFlagAlertEmail({
    subject: input.subject, batch, questionId: input.questionId,
    reason: input.reason, note: input.note, stemSnapshot,
    reporterName: user.name, reporterEmail: user.email,
  });
  return NextResponse.json({ ok: true, id: row.id, alreadyReported: false });
}
