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

/**
 * Score a finished WAEC paper and return the result with the
 * full review — the worked solution for every question.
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
 * account history. WAEC does none of that — it is paid-only at
 * entry (a student without an active subscription gets a 402
 * and no score), it never touches the JAMB paywall or the free
 * test-start count, and nothing is saved to the account: a WAEC
 * row in the shared Attempt table would mix into the JAMB
 * subject averages and offer a JAMB retry for a WAEC paper.
 * The score and review live in the test run only.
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
  // Paid-only at entry: the WAEC pages already refuse a
  // non-subscriber before the test starts, and this refuses
  // them again if their subscription lapsed mid-test — no score
  // and no review for a non-payer, ever.
  if (!(await hasActiveSubscription(user.id))) {
    return NextResponse.json(
      {
        error: "WAEC / GCE practice is for subscribers. Renew to see your score.",
        needsSubscription: true,
      },
      { status: 402 },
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
  const paper = await loadWaecPaper(submission.subject, submission.year);
  if (!paper) {
    return NextResponse.json({ error: "That WAEC paper is not available." }, { status: 404 });
  }
  await recordHit(userKey, WAEC_SCORING_USER_RULE);
  await recordHit(ipKey, WAEC_SCORING_IP_RULE);
  let scored: ReturnType<typeof scoreWaecPaper>;
  try {
    scored = scoreWaecPaper(paper, submission.answers);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid attempt." },
      { status: 400 },
    );
  }
  return NextResponse.json({
    ok: true,
    result: {
      correct: scored.correct,
      total: scored.total,
      percent: scored.percent,
    },
    review: scored.review,
  });
}
