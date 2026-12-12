import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { hasActiveSubscription } from "@/lib/subscription";
import { bookmarkLimitReached, validateBookmarkInput, BOOKMARK_LIMIT } from "@/lib/notebook";
import { findQuestion } from "@/lib/questionLookup.server";
import { toSearchResult } from "@/lib/questionSearch";

/**
 * My Notebook bookmarks.
 * - GET: the student's bookmarks, newest first, each resolved
 *   against the bank. A non-subscriber gets the same truncated
 *   preview as search — bookmarking while subscribed never
 *   becomes a free copy of the bank after the month ends.
 * - POST {subject, batch, questionId}: save one (idempotent).
 * - DELETE {subject, batch, questionId}: remove one.
 * Auth required for all three; a bookmark row only ever names
 * a question that really exists in the named set.
 */

function unavailable() {
  return NextResponse.json(
    { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
    { status: 503 },
  );
}

export async function GET() {
  if (!prisma) return unavailable();
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const subscribed = await hasActiveSubscription(user.id);
  const rows = await prisma.bookmark.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: BOOKMARK_LIMIT,
  });
  const bookmarks = [];
  for (const row of rows) {
    const entry = await findQuestion(
      row.subject as Parameters<typeof findQuestion>[0],
      row.batch,
      row.questionId,
    );
    // A bookmark whose question left the bank (corrected away)
    // is skipped, not shown broken; the row stays harmless.
    if (!entry) continue;
    bookmarks.push({
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      ...toSearchResult(entry, subscribed),
      bookmarked: true,
    });
  }
  return NextResponse.json({ bookmarks, subscribed });
}

async function readRef(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { error: NextResponse.json({ error: "Invalid JSON." }, { status: 400 }) };
  }
  const parsed = validateBookmarkInput(body);
  if (!parsed.ok) {
    return { error: NextResponse.json({ error: parsed.error }, { status: 400 }) };
  }
  return { ref: parsed.value };
}

export async function POST(request: Request) {
  if (!prisma) return unavailable();
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { ref, error } = await readRef(request);
  if (error || !ref) return error;
  const entry = await findQuestion(ref.subject, ref.batch, ref.questionId);
  if (!entry) return NextResponse.json({ error: "That question was not found." }, { status: 404 });

  const where = {
    userId_subject_batch_questionId: {
      userId: user.id,
      subject: ref.subject,
      batch: ref.batch,
      questionId: ref.questionId,
    },
  };
  const existing = await prisma.bookmark.findUnique({ where });
  if (!existing) {
    const count = await prisma.bookmark.count({ where: { userId: user.id } });
    if (bookmarkLimitReached(count, false)) {
      return NextResponse.json(
        { error: `Your notebook is full (${BOOKMARK_LIMIT} bookmarks). Remove some first.` },
        { status: 409 },
      );
    }
  }
  const row = await prisma.bookmark.upsert({
    where,
    create: { userId: user.id, subject: ref.subject, batch: ref.batch, questionId: ref.questionId },
    update: {},
  });
  return NextResponse.json({ ok: true, bookmarked: true, id: row.id });
}

export async function DELETE(request: Request) {
  if (!prisma) return unavailable();
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { ref, error } = await readRef(request);
  if (error || !ref) return error;
  await prisma.bookmark.deleteMany({
    where: {
      userId: user.id,
      subject: ref.subject,
      batch: ref.batch,
      questionId: ref.questionId,
    },
  });
  return NextResponse.json({ ok: true, bookmarked: false });
}
