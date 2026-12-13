import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { hasActiveSubscription } from "@/lib/subscription";
import {
  WAEC_SCORING_IP_RULE,
  WAEC_SCORING_USER_RULE,
  clientIp,
  isBlocked,
  recordHit,
  retryAfterMessage,
  waecScoringIpKey,
  waecScoringUserKey,
} from "@/lib/rateLimit";
import { loadWaecPaper, scoreWaecPaper, type WaecSubmittedAnswer } from "@/lib/waec";
import { WAEC_FREE_ANSWERS, closeWaecSession, getWaecSession, waecSessionKey } from "@/lib/waecSession";

/**
 * Score a finished WAEC paper and return the result with the
 * review — the worked solution for every question.
 *
 * POST /api/waec/attempts
 * Body: { subject, year, answers: [{ id, chosen }] } — question
 * ids + chosen option letters only, no scores, no question text.
 * The score is computed HERE, by looking every question up in
 * the server's own WAEC bank (see scoreWaecPaper in
 * src/lib/waec), so a tampered client cannot inflate it.
 *
 * This is a separate route from POST /api/attempts on purpose:
 * the JAMB route scores against the JAMB banks, enforces the
 * 10-free-answers paywall, and saves an Attempt row to the
 * account history. WAEC scores against its own bank, enforces
 * its OWN trial, and never touches the JAMB paywall or the JAMB
 * free-test-start count — and nothing is saved to the account:
 * a WAEC row in the shared Attempt table would mix into the
 * JAMB subject averages and offer a JAMB retry for a WAEC paper.
 * The score and review live in the test run only.
 *
 * The trial, enforced here server-side (the room's view budget
 * is only the first line of defence):
 *
 * - The test must have been started through the test page, which
 *   pins the shuffled test (see src/lib/waecSession). A
 *   submission with no pin is refused with a 404 — there is no
 *   way to score a paper that was never started.
 * - A student WITHOUT an active subscription is scored and
 *   reviewed on the FIRST 10 questions of their pinned test
 *   only — the free 10 they were allowed to open. Answers for
 *   questions beyond those 10 are ignored, so a tampered client
 *   that submits answers for the whole paper still gets no score
 *   and no review beyond the free 10. The result is out of 10.
 * - A submission with NO answered questions is refused with a
 *   400 and no review — a 0-answer test is never scored, never
 *   auto-submitted and never shown a review (the same rule as
 *   the JAMB mock, PR #47).
 * - A subscriber is scored on the whole paper, as before.
 *
 * Scoring is rate-limited like the JAMB scorer — 30 an hour
 * per account, 120 per address — on WAEC-only keys, so a WAEC
 * submission never eats a JAMB scoring budget.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const data = body as {
    subject?: unknown;
    year?: unknown;
    answers?: unknown;
  };
  if (
    typeof data.subject !== "string" ||
    !data.subject.trim() ||
    !Number.isInteger(data.year) ||
    !Array.isArray(data.answers) ||
    data.answers.some(
      (a) =>
        !a ||
        typeof a !== "object" ||
        typeof (a as { id?: unknown }).id !== "string" ||
        !((a as { chosen?: unknown }).chosen === null ||
          typeof (a as { chosen?: unknown }).chosen === "string"),
    )
  ) {
    return NextResponse.json({ error: "Invalid attempt." }, { status: 400 });
  }
  const submission = {
    subject: data.subject,
    year: data.year as number,
    answers: data.answers as WaecSubmittedAnswer[],
  };
  // The test must have been started through the test page: the
  // pin holds the shuffled order this student was given, and
  // the first 10 of it are the free 10 a non-subscriber may be
  // scored on. No pin, no score.
  const pin = await getWaecSession(user.id, waecSessionKey(submission.subject, submission.year));
  if (!pin) {
    return NextResponse.json({ error: "That WAEC paper is not available." }, { status: 404 });
  }
  const paper = await loadWaecPaper(submission.subject, submission.year);
  if (!paper) {
    return NextResponse.json({ error: "That WAEC paper is not available." }, { status: 404 });
  }
  // A 0-answer test is never scored and never shown a review.
  if (!submission.answers.some((a) => a.chosen !== null)) {
    return NextResponse.json(
      { error: "Answer at least one question before submitting." },
      { status: 400 },
    );
  }
  const userKey = waecScoringUserKey(user.id);
  const ipKey = waecScoringIpKey(clientIp(request));
  const [userBlocked, ipBlocked] = await Promise.all([isBlocked(userKey), isBlocked(ipKey)]);
  if (userBlocked.blocked || ipBlocked.blocked) {
    const retryAfterSeconds = Math.max(userBlocked.retryAfterSeconds, ipBlocked.retryAfterSeconds);
    return NextResponse.json(
      { error: `Too many scoring requests. ${retryAfterMessage(retryAfterSeconds)}` },
      { status: 429 },
    );
  }
  await recordHit(userKey, WAEC_SCORING_USER_RULE);
  await recordHit(ipKey, WAEC_SCORING_IP_RULE);
  // A non-subscriber is scored and reviewed on the first 10
  // questions of their pinned test only — the free 10. The
  // restriction is by id, in pinned order, so the shuffle can
  // never break it and a tampered client cannot choose which
  // 10 get scored. A subscriber is scored on the whole paper.
  const subscribed = await hasActiveSubscription(user.id);
  // Always score in pinned (shuffled) order — the order the
  // student actually saw — so the review lines up question by
  // question with how they answered. A subscriber is scored on
  // the whole pinned test; a non-subscriber only its first 10.
  const answeredIds = pin.questionIds.filter((id) =>
    submission.answers.some((a) => a.id === id && a.chosen !== null),
  );
  const questionIds = subscribed
    ? pin.questionIds
    : answeredIds.slice(0, WAEC_FREE_ANSWERS);
  let scored: ReturnType<typeof scoreWaecPaper>;
  try {
    scored = scoreWaecPaper(paper, submission.answers, { questionIds });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid attempt." },
      { status: 400 },
    );
  }
  // Submission closes the session: reopening this paper must
  // start a fresh attempt (Timed/Untimed choice, new shuffle),
  // never resume the submitted one. A close failure must not
  // lose the result the student just earned, so it is
  // best-effort here — the pin still expires on its own.
  try {
    await closeWaecSession(user.id, pin.sessionKey);
  } catch {
    // Result still returned below.
  }
  const review = subscribed
    ? scored.review
    : scored.review.map((item) => ({
        ...item,
        displayNumber: pin.questionIds.indexOf(item.id) + 1,
      }));
  return NextResponse.json({
    ok: true,
    result: {
      correct: scored.correct,
      // A free student is scored out of their 10 free answers,
      // even when they answered fewer; review covers only the
      // questions they actually answered.
      total: subscribed ? scored.total : WAEC_FREE_ANSWERS,
      percent: subscribed
        ? scored.percent
        : Math.round((scored.correct / WAEC_FREE_ANSWERS) * 100),
    },
    review,
    ...(subscribed ? {} : { limitedToFree: true }),
  });
}
