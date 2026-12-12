import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import {
  WAEC_ANSWERS_IP_RULE,
  WAEC_ANSWERS_USER_RULE,
  clientIp,
  isBlocked,
  recordHit,
  retryAfterMessage,
  waecAnswersIpKey,
  waecAnswersUserKey,
} from "@/lib/rateLimit";
import { hasActiveSubscription } from "@/lib/subscription";
import { loadWaecPaper, type WaecSubmittedAnswer } from "@/lib/waec";
import {
  WAEC_FREE_VIEW_LIMIT,
  getWaecSession,
  saveWaecAnswers,
} from "@/lib/waecSession";

/**
 * Save the student's picked answers so far in a WAEC test, so a
 * page refresh resumes the picks — and the question they were
 * on — instead of starting over.
 *
 * POST /api/waec/answers
 * Body: { sessionKey, answers: [{ id, chosen }], current? } —
 * the FULL answers list in pinned order, chosen null when
 * unanswered, exactly as the room sends it, plus the display
 * index the student was on. A partial list is refused:
 * storing one would silently drop the answers it does not
 * carry. `current` is optional and defaults to 0; when given
 * it must be an integer inside the paper, or the save is
 * refused — a stale or out-of-range position never lands.
 *
 * The pin must exist — there is no way to save answers for a
 * test that was never started. Every id must be one of the
 * pin's question ids, exactly once, and every chosen letter
 * must be one of that question's options in the bank (or, when
 * the bank no longer carries the question, a single A–E letter
 * — a bank correction after pinning must never destroy the
 * student's picks). Anything else is a 400.
 *
 * Saving is only storage: it never records a view, never
 * serves a stem, and never touches the scoring rules. A stored
 * answer for a question the student has not opened yet just
 * sits on the row until that question is legitimately opened
 * through GET /api/waec/questions — restoring answers cannot
 * show a stem by itself, and the scoring route still caps
 * non-subscribers at the first 10 and ignores answers beyond
 * it. A restored position on a paywalled question shows the
 * subscribe prompt there, exactly as if the student had
 * navigated to it — the room still fetches that stem through
 * the view budget. Subscribers and non-subscribers alike get
 * persistence: it is about the student's own answers, not the
 * paywall.
 *
 * Saving is rate-limited on WAEC-only keys — 600 an hour per
 * account, 1200 per address — so a WAEC save never eats a
 * JAMB budget. The cap is far above the scorer's once-per-
 * paper 30 because a save fires on every pick (debounced):
 * a whole paper saves at most once per question.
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
    sessionKey?: unknown;
    answers?: unknown;
    current?: unknown;
  };
  if (
    typeof data.sessionKey !== "string" ||
    !data.sessionKey.trim() ||
    !Array.isArray(data.answers) ||
    (data.current !== undefined &&
      (typeof data.current !== "number" || !Number.isInteger(data.current))) ||
    data.answers.some(
      (a) =>
        !a ||
        typeof a !== "object" ||
        typeof (a as { id?: unknown }).id !== "string" ||
        !((a as { chosen?: unknown }).chosen === null ||
          typeof (a as { chosen?: unknown }).chosen === "string"),
    )
  ) {
    return NextResponse.json({ error: "Invalid answers." }, { status: 400 });
  }
  const answers = data.answers as WaecSubmittedAnswer[];
  const pin = await getWaecSession(user.id, data.sessionKey);
  if (!pin) {
    return NextResponse.json({ error: "That WAEC paper is not available." }, { status: 404 });
  }
  // The position the student was on — 0 when the room did not
  // send one. It must sit inside this paper: a stale or
  // out-of-range position never lands.
  const current = data.current === undefined ? 0 : (data.current as number);
  if (current < 0 || current >= pin.questionIds.length) {
    return NextResponse.json({ error: "Invalid answers." }, { status: 400 });
  }
  // The full list, in pinned order, exactly once each: a
  // partial list would silently drop the answers it does not
  // carry, and an unknown id is not this student's test.
  const seen = new Set<string>();
  for (const answer of answers) {
    if (seen.has(answer.id) || !pin.questionIds.includes(answer.id)) {
      return NextResponse.json({ error: "Invalid answers." }, { status: 400 });
    }
    seen.add(answer.id);
  }
  if (seen.size !== pin.questionIds.length) {
    return NextResponse.json({ error: "Invalid answers." }, { status: 400 });
  }
  // Every chosen letter must be one of that question's options
  // in the bank. When the bank no longer carries the question
  // (a correction after pinning), a single A–E letter still
  // passes — the save must never destroy picks over that.
  const paper = await loadWaecPaper(pin.subjectSlug, pin.year);
  if (!paper) {
    return NextResponse.json({ error: "That WAEC paper is not available." }, { status: 404 });
  }
  for (const answer of answers) {
    if (answer.chosen === null) continue;
    const question = paper.questions.find((q) => q.id === answer.id);
    if (question) {
      if (!(answer.chosen in question.options)) {
        return NextResponse.json({ error: "Invalid answers." }, { status: 400 });
      }
    } else if (!/^[A-E]$/.test(answer.chosen)) {
      return NextResponse.json({ error: "Invalid answers." }, { status: 400 });
    }
  }
  // Paywall, enforced on save (2026-12-12 leak: an unpaid
  // student saved 15 answers and submitted): a student without
  // an active subscription may hold at most WAEC_FREE_VIEW_LIMIT
  // answered questions in one test. An 11th answer is refused
  // whole — nothing is stored — with the subscribe prompt the
  // room already understands. Subscribers are uncapped.
  if (
    answers.filter((a) => a.chosen !== null).length > WAEC_FREE_VIEW_LIMIT &&
    !(await hasActiveSubscription(user.id))
  ) {
    return NextResponse.json(
      {
        error: `You have answered your ${WAEC_FREE_VIEW_LIMIT} free questions for this test. Subscribe for full usage to answer more.`,
        needsSubscription: true,
        freeViewLimit: WAEC_FREE_VIEW_LIMIT,
      },
      { status: 402 },
    );
  }
  const userKey = waecAnswersUserKey(user.id);
  const ipKey = waecAnswersIpKey(clientIp(request));
  const [userBlocked, ipBlocked] = await Promise.all([isBlocked(userKey), isBlocked(ipKey)]);
  if (userBlocked.blocked || ipBlocked.blocked) {
    const retryAfterSeconds = Math.max(userBlocked.retryAfterSeconds, ipBlocked.retryAfterSeconds);
    return NextResponse.json(
      { error: `Too many save requests. ${retryAfterMessage(retryAfterSeconds)}` },
      { status: 429 },
    );
  }
  await recordHit(userKey, WAEC_ANSWERS_USER_RULE);
  await recordHit(ipKey, WAEC_ANSWERS_IP_RULE);
  const saved = await saveWaecAnswers(user.id, data.sessionKey, answers, current);
  if (!saved) {
    return NextResponse.json({ error: "That WAEC paper is not available." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
