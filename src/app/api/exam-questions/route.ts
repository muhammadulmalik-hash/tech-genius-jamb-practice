import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { FREE_VIEW_LIMIT, checkQuestionView, getPinnedQuestion, recordQuestionView } from "@/lib/examSession";
import { hasActiveSubscription } from "@/lib/subscription";
import { loadQuestionBank } from "@/lib/questions";
import { toClientExam } from "@/lib/jamb";

/**
 * Serve ONE question's stem to the exam room.
 *
 * GET /api/exam-questions?sessionKey=<key>&index=<n>
 *
 * The mock and practice pages send the browser only the exam
 * shell — the question ids, no stems (see src/lib/examDelivery).
 * While the student takes the test, the exam room fetches the
 * stem of the question it is showing, one at a time, from here.
 *
 * The question is named by its INDEX into the student's pinned
 * exam (see src/lib/examSession), never by id: the pin holds
 * the exact questions — batch, group and shuffled order — this
 * student was given when the test started, and only an index
 * inside that pin is served. A question from another set, group
 * or test cannot be asked for, and there is no id parameter to
 * enumerate the bank with. The stem comes back client-safe —
 * no correct answer, no explanation (see toClientExam) — and
 * is never cached: it belongs to this student's test, right now.
 *
 * No rate limit of its own: fetching one question at a time IS
 * the normal path — a mock fetches up to 180 questions, a
 * practice session up to 420 — so a per-fetch counter would
 * tax every legitimate student while still not stopping a
 * determined one (any cap generous enough for a classroom
 * allows the 180 fetches a mock needs). The protection here is
 * the pin itself: only this student's own exam, only by index,
 * only while signed in.
 *
 * On top of the pin, a student WITHOUT an active subscription
 * has a VIEW BUDGET: they may open any 10 distinct questions
 * in this test — the first 10 display-order indices they open
 * — and the 11th distinct question is refused with a 402 and
 * `needsSubscription: true`, which the exam room shows as a
 * subscribe prompt. Re-opening a question already viewed is
 * always allowed and costs nothing from the budget, and a
 * subscriber has no budget at all. The budget is counted in
 * display-order indices, not stored indices: the exam shows
 * questions in shuffled display order, so a cap on stored
 * indices 0–9 would block the very first question a free user
 * opens. Viewed indices are recorded on the ExamSession row
 * (see recordQuestionView in src/lib/examSession), so the
 * budget survives reloads and the return from paying — and a
 * student who pays mid-test comes back a subscriber and is
 * uncapped. That closes the residual exposure this comment
 * used to state as open: a free user clicking through every
 * question one by one now sees only the first 10 distinct
 * stems in a test, never the whole exam. The budget is
 * separate from the 10-free-ANSWERS paywall (see FREE_ANSWERS
 * in src/lib/jamb): either limit stops a free user, each in
 * its own place.
 *
 * Prefetching — GET /api/exam-questions?sessionKey=<key>&index=<n>&prefetch=1:
 * while the student reads one question, the exam room fetches
 * the NEXT question's stem in the background (see the prefetch
 * effect in components/ExamRoom), so moving on never waits on
 * the network. A prefetch is the same stem through the same
 * pin — one question only, never the whole exam — and it is
 * refused exactly like a display fetch when the pin is missing
 * or the index is outside it. The difference is the budget: a
 * prefetch only CHECKS it (see checkQuestionView), it never
 * records a view, so a prefetched question the student never
 * opens costs nothing — the view is recorded by the display
 * fetch when the student opens it. A prefetch that finds the
 * budget spent is refused with the same 402 and no stem, so a
 * free user can never see an 11th stem by way of a prefetch.
 */
/** The 402 a free user gets for an 11th distinct question — display fetch or prefetch alike: the subscribe prompt, and no stem. */
function viewBudgetRefused() {
  return NextResponse.json(
    {
      error: `You have viewed your ${FREE_VIEW_LIMIT} free questions for this test. Subscribe for full usage to see more.`,
      needsSubscription: true,
      freeViewLimit: FREE_VIEW_LIMIT,
    },
    { status: 402 },
  );
}

export async function GET(request: Request) {
  if (!prisma) {
    return NextResponse.json(
      { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
      { status: 503 },
    );
  }
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const url = new URL(request.url);
  const sessionKey = url.searchParams.get("sessionKey") ?? "";
  const rawIndex = url.searchParams.get("index") ?? "";
  // A prefetch asks for the next question's stem before the
  // student opens it (see the header comment). Any value other
  // than exactly "1" is a display fetch — the budget is
  // recorded only when the question is actually opened.
  const isPrefetch = url.searchParams.get("prefetch") === "1";
  // Number("") is 0, so an empty index must be rejected
  // explicitly — it is not index 0.
  const index = rawIndex === "" ? NaN : Number(rawIndex);
  if (
    !sessionKey.trim() ||
    !Number.isInteger(index) ||
    index < 0 ||
    // The index is the only thing the browser sends: no id
    // parameter exists, so a question cannot be asked for by id.
    url.searchParams.has("id") ||
    url.searchParams.has("questionId")
  ) {
    return NextResponse.json({ error: "Invalid question." }, { status: 400 });
  }
  // The pinned question: the id and subject at this index of
  // this student's own exam, from the batch it was assembled
  // from — or nothing, when there is no pin, it has expired,
  // or the index is outside the exam. One message for all of
  // those, so the response never says which of them it was.
  const pinned = await getPinnedQuestion(user.id, sessionKey, index);
  if (!pinned) {
    return NextResponse.json(
      { error: "That question is not part of this test." },
      { status: 404 },
    );
  }
  // The view budget, for a student without an active
  // subscription: the first 10 distinct questions in this test
  // are free to open; the 11th distinct one is refused with a
  // 402 the exam room shows as a subscribe prompt. Re-opening
  // a question already viewed is always allowed, and a
  // subscriber is never checked or recorded — no budget at all.
  // The recording happens before the stem is served, so a
  // refused fetch never leaks the question it asked for. A
  // prefetch only checks the budget and records nothing: the
  // view is recorded when the student opens the question.
  if (!(await hasActiveSubscription(user.id))) {
    if (isPrefetch) {
      const decision = await checkQuestionView(user.id, sessionKey, index);
      if (decision === null) {
        // The pin was there a moment ago and its row is gone now.
        return NextResponse.json(
          { error: "That question is not part of this test." },
          { status: 404 },
        );
      }
      if (!decision.allowed) return viewBudgetRefused();
    } else {
      const view = await recordQuestionView(user.id, sessionKey, index);
      if (view === null) {
        // The pin was there a moment ago and its row is gone now.
        return NextResponse.json(
          { error: "That question is not part of this test." },
          { status: 404 },
        );
      }
      if (!view.allowed) return viewBudgetRefused();
    }
  }
  const bank = await loadQuestionBank(pinned.subject, pinned.batch);
  const found = bank.find((q) => q.id === pinned.id);
  if (!found) {
    return NextResponse.json(
      { error: "That question is not part of this test." },
      { status: 404 },
    );
  }
  // Strip the answer and the explanation, exactly like the
  // page used to strip the whole exam: the fetch serves a
  // stem to answer, never the key.
  const [question] = toClientExam({
    mode: pinned.mode,
    title: pinned.title,
    durationMin: pinned.durationMin,
    sections: [{ subject: pinned.subject, questions: [{ ...found, subject: pinned.subject }] }],
    questions: [{ ...found, subject: pinned.subject }],
  }).questions;
  return NextResponse.json(
    { question },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}
