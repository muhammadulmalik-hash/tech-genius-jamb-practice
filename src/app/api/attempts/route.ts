import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { FREE_ANSWERS, type ScoreSubmission, type SubjectSlug, type SubmittedAnswer } from "@/lib/jamb";
import {
  ATTEMPTS_IP_RULE,
  ATTEMPTS_USER_RULE,
  attemptsIpKey,
  attemptsUserKey,
  clientIp,
  isBlocked,
  recordHit,
  retryAfterMessage,
} from "@/lib/rateLimit";
import { scoreSubmission, ScoringError } from "@/lib/scoring";
import { hasActiveSubscription } from "@/lib/subscription";
import { withDbRetry } from "@/lib/dbRetry";

function unavailable() {
  return NextResponse.json(
    { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
    { status: 503 },
  );
}

/**
 * Score a finished mock or practice session and save it to the
 * student's progress history. The browser sends ONLY question ids
 * + chosen answers (see ScoreSubmission in src/lib/jamb) — no
 * score, no correct answers, no question text. The score is
 * computed HERE, by looking every question up in the server's
 * own banks (see src/lib/scoring), so a tampered client cannot
 * inflate it: there is no client-sent totalScore to trust, and
 * the old {result, exam} body is rejected outright. The attempt
 * is only ever saved to the signed-in student's own account.
 * Body: a ScoreSubmission. Returns { ok, id, savedToAccount,
 * result, review } — the server-computed result and the review:
 * only the questions the student may review (the whole exam for
 * a subscriber, the free-review set for anyone else — the rest
 * of the exam is not in the review at all).
 *
 * The free-answers rule is enforced HERE, on the server, BEFORE
 * any scoring: a student without an active subscription may only
 * submit at most 10 answered questions. The exam room stops them
 * answering an 11th; this stops a tampered client that calls this
 * endpoint directly. A non-subscriber who submits more than 10
 * answered questions gets a 402 and NO score and NO review at all
 * — the score itself is the paid value of a mock, so returning it
 * would hand the core of the product to a non-payer for free.
 * (A subscriber, or a non-subscriber within the 10 free answers,
 * is scored and returned as before; a non-subscriber within the
 * allowance still saves to the account, and savedToAccount says so.)
 */
export async function POST(request: Request) {
  if (!prisma) return unavailable();
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const data = body as {
    mode?: unknown;
    title?: unknown;
    durationMin?: unknown;
    subjects?: unknown;
    answers?: unknown;
    order?: unknown;
    autoSubmitted?: unknown;
    sessionKey?: unknown;
    startedAt?: unknown;
    save?: unknown;
  };
  // The outer shape. The inner shape — every answer an id + a
  // chosen option, no duplicates — is checked by scoreSubmission.
  // Anything else in the body (a client-sent result, a
  // totalScore, a saved exam) is ignored: it is never read.
  if (
    (data.mode !== "mock" && data.mode !== "practice") ||
    typeof data.title !== "string" ||
    !data.title.trim() ||
    (data.durationMin !== null &&
      (typeof data.durationMin !== "number" ||
        !Number.isFinite(data.durationMin) ||
        data.durationMin < 0)) ||
    !Array.isArray(data.subjects) ||
    data.subjects.some((s) => typeof s !== "string") ||
    !Array.isArray(data.answers) ||
    (data.order !== undefined &&
      data.order !== null &&
      (!Array.isArray(data.order) || data.order.some((o) => typeof o !== "number"))) ||
    (data.autoSubmitted !== undefined && typeof data.autoSubmitted !== "boolean") ||
    (data.sessionKey !== undefined && typeof data.sessionKey !== "string") ||
    (data.startedAt !== undefined &&
      (typeof data.startedAt !== "number" ||
        !Number.isFinite(data.startedAt) ||
        data.startedAt <= 0)) ||
    (data.save !== undefined && typeof data.save !== "boolean")
  ) {
    return NextResponse.json({ error: "Invalid attempt." }, { status: 400 });
  }
  const submission: ScoreSubmission = {
    mode: data.mode,
    title: data.title,
    durationMin: data.durationMin as number | null,
    subjects: data.subjects as SubjectSlug[],
    answers: data.answers as SubmittedAnswer[],
    order: Array.isArray(data.order) ? (data.order as number[]) : null,
    autoSubmitted: data.autoSubmitted === true,
    sessionKey: typeof data.sessionKey === "string" ? data.sessionKey : undefined,
    startedAt:
      typeof data.startedAt === "number" && Number.isFinite(data.startedAt) && data.startedAt > 0
        ? data.startedAt
        : undefined,
    save: data.save !== false,
  };
  const subscribed = await hasActiveSubscription(user.id);
  // Scoring is the most expensive thing a signed-in student can
  // ask for, and it had no limit at all — one account could
  // hammer it and run the server (and the serverless bill) up.
  // A real student scores once per finished test, so 30 an hour
  // per account (120 per address, for a classroom behind one
  // connection) is generous and only stops abuse. Checked here,
  // before any scoring; counted below, only for requests that
  // actually reach the scorer.
  const userKey = attemptsUserKey(user.id);
  const ipKey = attemptsIpKey(clientIp(request));
  const [userBlocked, ipBlocked] = await Promise.all([
    isBlocked(userKey),
    isBlocked(ipKey),
  ]);
  if (userBlocked.blocked || ipBlocked.blocked) {
    const retryAfterSeconds = Math.max(
      userBlocked.retryAfterSeconds,
      ipBlocked.retryAfterSeconds,
    );
    return NextResponse.json(
      { error: `Too many scoring requests. ${retryAfterMessage(retryAfterSeconds)}` },
      { status: 429 },
    );
  }
  // Paywall, enforced before any scoring: a non-subscriber may
  // submit at most FREE_ANSWERS answered questions. Count from
  // the submitted ids + chosen answers (the same count the
  // scorer would produce), so a tampered client that answers
  // more gets nothing back — no score, no review, no save.
  const submittedAnsweredCount = submission.answers.filter(
    (a) => a.chosen !== null,
  ).length;
  if (!subscribed && submittedAnsweredCount > FREE_ANSWERS) {
    return NextResponse.json(
      { error: "Subscribe for full usage to answer more than 10 questions." },
      { status: 402 },
    );
  }
  // Count this scoring against both limits — the request passed
  // the paywall, so it is about to do the expensive work.
  await recordHit(userKey, ATTEMPTS_USER_RULE);
  await recordHit(ipKey, ATTEMPTS_IP_RULE);
  let scored: Awaited<ReturnType<typeof scoreSubmission>>;
  try {
    scored = await scoreSubmission(submission, subscribed);
  } catch (err) {
    // A malformed submission, or questions the banks do not hold.
    if (err instanceof ScoringError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    throw err;
  }
  const { result, review, exam, answers } = scored;
  const answeredCount = answers.filter((a) => a !== null).length;
  const maySave =
    submission.save !== false && (answeredCount <= FREE_ANSWERS || subscribed);
  let attemptId: string | null = null;
  const db = prisma;
  if (maySave) {
    const correct = result.subjects.reduce((sum, s) => sum + s.correct, 0);
    const total = result.subjects.reduce((sum, s) => sum + s.total, 0);
    // The saved attempt keeps the server-looked-up questions
    // (with their answers) and the server-computed score — that
    // is the student's own saved attempt, served server-side, so
    // the account page review still works. Nothing here came from
    // the client except the chosen options.
    const attemptData = {
      userId: user.id,
      mode: result.mode,
      title: result.title,
      subjects: result.subjects.map((s) => s.subject),
      totalScore: result.totalScore,
      totalPossible: result.totalPossible,
      correct,
      total,
      breakdown: result.subjects as unknown as Prisma.InputJsonValue,
      answers,
      questions: exam.questions as unknown as Prisma.InputJsonValue,
      autoSubmitted: result.autoSubmitted,
      sessionKey: submission.sessionKey ?? null,
      startedAt:
        submission.startedAt !== undefined ? new Date(submission.startedAt) : null,
    };
    try {
      if (submission.sessionKey && submission.startedAt !== undefined) {
        // One saved attempt per sitting of a test: the leave
        // auto-submit (closing, minimising or refreshing a timed
        // mock) and the final submit of the same sitting carry
        // the same session key and the same start time, so the
        // final submit replaces the auto-submit's row instead of
        // adding a second attempt for one test — the mock group,
        // which counts saved mock attempts, advances exactly
        // once. The session key alone names the test, never one
        // sitting (the mock group cycles 1..7, a practice subject
        // keeps its settings), so the start time is part of the
        // identity: a later sitting of the same test starts at a
        // different time and is its own attempt and its own row.
        const where = {
          userId_sessionKey_startedAt: {
            userId: user.id,
            sessionKey: submission.sessionKey,
            startedAt: new Date(submission.startedAt),
          },
        };
        // The whole read-then-upsert retries once on a dead
        // connection (see ./dbRetry): it is idempotent, because
        // a retry after a write that landed re-reads the same
        // row and upserts the same values into it.
        attemptId = await withDbRetry(async () => {
          const existing = await db.attempt.findUnique({ where });
          if (existing && !existing.autoSubmitted && submission.autoSubmitted === true) {
            // An auto-submit must never overwrite a final attempt:
            // this sitting was already finished by the student (or
            // by the timer), so the leave submit that raced in
            // after it changes nothing — the saved attempt stands.
            return existing.id;
          }
          const attempt = await db.attempt.upsert({
            where,
            update: attemptData,
            create: attemptData,
          });
          return attempt.id;
        });
      } else {
        // No sitting identity (a client from before this shipped):
        // save as before, a row of its own. No retry here: a
        // create that landed but whose response was lost would
        // be doubled by a second attempt.
        const attempt = await db.attempt.create({ data: attemptData });
        attemptId = attempt.id;
      }
    } catch (err) {
      // The score is still the student's to see — only the save
      // failed, and savedToAccount below says so truthfully.
      // Capture it: the leave auto-submit never reads this
      // response, so without the capture a save failure is
      // invisible to everyone but the student reading the
      // results page.
      Sentry.captureException(err, {
        extra: {
          mode: submission.mode,
          autoSubmitted: submission.autoSubmitted === true,
          hasSittingIdentity:
            submission.sessionKey !== undefined &&
            submission.startedAt !== undefined,
        },
      });
      attemptId = null;
    }
  }
  return NextResponse.json({
    ok: true,
    id: attemptId,
    savedToAccount: attemptId !== null,
    result,
    review,
  });
}

/**
 * Delete the signed-in student's whole session history — every
 * saved attempt, free or paid, AND every synced offline-pack
 * attempt, since both appear in Recent sessions. Only ever the
 * caller's own rows: both deletes are scoped to their user id,
 * so another student's history is never touched. The account
 * page refreshes afterwards, so the list and the subject
 * averages that came from those sessions clear together.
 * Downloaded packs themselves stay (they can still be practised
 * and re-synced); subscriptions, profile and course are
 * untouched. Requires sign-in.
 */
export async function DELETE() {
  if (!prisma) return unavailable();
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const [attempts, offlineAttempts] = await prisma.$transaction([
    prisma.attempt.deleteMany({ where: { userId: user.id } }),
    prisma.offlinePackAttempt.deleteMany({ where: { userId: user.id } }),
  ]);
  return NextResponse.json({
    ok: true,
    deleted: attempts.count + offlineAttempts.count,
  });
}
