import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { hasActiveSubscription } from "@/lib/subscription";
import { loadWaecPaper, toWaecClientQuestions } from "@/lib/waec";
import {
  WAEC_FREE_VIEW_LIMIT,
  recordWaecQuestionRun,
  checkWaecQuestionView,
  getWaecPinnedQuestion,
  getWaecPinnedQuestions,
  recordWaecQuestionView,
} from "@/lib/waecSession";

/**
 * Serve WAEC question stems to the exam room — one at a time,
 * or a run at once.
 *
 * GET /api/waec/questions?sessionKey=<key>&index=<n>
 * GET /api/waec/questions?sessionKey=<key>&indices=<n,n,...>
 *
 * The WAEC test page sends the browser only the pinned test's
 * question ids, in shuffled order — no stems (see
 * src/app/waec/[subject]/[year]/page.tsx). While the student
 * takes the test, the exam room fetches the stems it needs
 * from here.
 *
 * A question is named by its INDEX into the student's pinned
 * test (see src/lib/waecSession), never by id: the pin holds
 * the exact questions — the paper and the shuffled order —
 * this student was given when the test started, and only an
 * index inside that pin is served. A question from another
 * paper cannot be asked for, and there is no id parameter to
 * enumerate the bank with. The stems come back client-safe —
 * no correct answer, no worked solution (see
 * toWaecClientQuestions in src/lib/waec) — and are never
 * cached: they belong to this student's test, right now.
 *
 * No rate limit of its own: fetching stems IS the normal path
 * — a paper fetches up to 80 questions — so a per-fetch
 * counter would tax every legitimate student while still not
 * stopping a determined one. The protection here is the pin
 * itself: only this student's own test, only by index, only
 * while signed in.
 *
 * On top of the pin, a student WITHOUT an active subscription
 * has a VIEW BUDGET: they may open any 10 distinct questions
 * in this test — the first 10 display-order indices they open
 * — and the 11th distinct question is refused with a 402 and
 * `needsSubscription: true`, which the exam room shows as a
 * subscribe prompt. Re-opening a question already viewed is
 * always allowed and costs nothing from the budget, and a
 * subscriber has no budget at all. The budget is counted in
 * display-order indices, not paper numbers: the test shows
 * questions in shuffled order, so a cap on paper numbers 1–10
 * would block the very first question a free user opens.
 * Viewed indices are recorded on the WaecSession row (see
 * recordWaecQuestionView in src/lib/waecSession), so the
 * budget survives reloads and the return from paying — and a
 * student who pays mid-test comes back a subscriber and is
 * uncapped. A free user clicking through every question one
 * by one sees only the first 10 distinct stems in a test,
 * never the whole paper.
 *
 * Prefetching — GET /api/waec/questions?sessionKey=<key>&index=<n>&prefetch=1:
 * a single stem fetched before the student opens it is the
 * same stem through the same pin, refused exactly like a
 * display fetch when the pin is missing or the index is
 * outside it. The difference is the budget: a prefetch only
 * CHECKS it (see checkWaecQuestionView), it never records a
 * view, so a prefetched question the student never opens
 * costs nothing — the view is recorded by the display fetch
 * when the student opens it. A prefetch that finds the budget
 * spent is refused with the same 402 and no stem, so a free
 * user can never see an 11th stem by way of a prefetch. This
 * mirrors the JAMB prefetch (PR #62): same prefetch=1
 * parameter, same check-only rule, same 402.
 *
 * Run fetching — GET /api/waec/questions?sessionKey=<key>&indices=<n,n,...>:
 * on a slow connection even one fetch per question is one
 * chance per question to fail, so the exam room fetches a RUN
 * of stems in a single request and keeps them, moving through
 * the run with no fetch at all (see the fetch effects in
 * components/WaecExamRoom). The indices are the display-order
 * indices of the run the student is entering — still only
 * indices into this student's own pin, still no id parameter.
 * A run records NO views, exactly like a prefetch: the budget
 * counts questions actually opened, so the run only checks
 * which of its stems the student may be sent (see
 * checkWaecQuestionRun), and each stem's view is recorded by
 * the display fetch when the student opens that question. The
 * check is made in request order, as if the questions were
 * opened one by one in that order, so a run response NEVER
 * carries a stem beyond the remaining budget: the stems past
 * it come back as refused entries with no stem at all, and
 * the paywall still meets the student on the 11th distinct
 * question they open. A subscriber's run is never checked and
 * comes back whole. A run is capped in length (see
 * MAX_RUN_LENGTH) and served whole or not at all: a missing
 * pin, or any index outside it, is the same 404 as a single
 * fetch — the response never says which index was wrong.
 */
/** The longest run one request may ask for — the room fetches runs of 10; the cap only bounds the payload. */
const MAX_RUN_LENGTH = 20;

/** The 402 a free user gets for an 11th distinct question — display fetch or prefetch alike: the subscribe prompt, and no stem. */
function viewBudgetRefused() {
  return NextResponse.json(
    {
      error: `You have viewed your ${WAEC_FREE_VIEW_LIMIT} free questions for this test. Subscribe for full usage to see more.`,
      needsSubscription: true,
      freeViewLimit: WAEC_FREE_VIEW_LIMIT,
    },
    { status: 402 },
  );
}

/** The one 404 for a missing pin or an index outside it — the response never says which. */
function notPartOfThisTest() {
  return NextResponse.json(
    { error: "That question is not part of this test." },
    { status: 404 },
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
  // The index (or indices) is the only thing the browser
  // sends: no id parameter exists, so a question cannot be
  // asked for by id — in a run any more than one at a time.
  if (
    !sessionKey.trim() ||
    url.searchParams.has("id") ||
    url.searchParams.has("questionId")
  ) {
    return NextResponse.json({ error: "Invalid question." }, { status: 400 });
  }
  // A run asks for several indices at once; a single fetch
  // asks for one. Both at once is neither — reject it rather
  // than guess which was meant.
  const rawIndices = url.searchParams.get("indices");
  if (rawIndices !== null) {
    if (url.searchParams.has("index")) {
      return NextResponse.json({ error: "Invalid question." }, { status: 400 });
    }
    return serveRun(user.id, sessionKey, rawIndices);
  }
  return serveOne(user.id, sessionKey, url);
}

/**
 * Serve a run of stems in one response — check-only, exactly
 * like a prefetch: no view is recorded for any of them, and
 * the stems past the free view budget are withheld as refused
 * entries (see the header comment).
 */
async function serveRun(userId: string, sessionKey: string, rawIndices: string) {
  // Number("") is 0, so an empty entry must be rejected
  // explicitly — it is not index 0.
  const parts = rawIndices.split(",");
  const indices = parts.map((part) => (part.trim() === "" ? NaN : Number(part)));
  if (
    indices.length === 0 ||
    indices.length > MAX_RUN_LENGTH ||
    indices.some((index) => !Number.isInteger(index) || index < 0)
  ) {
    return NextResponse.json({ error: "Invalid question." }, { status: 400 });
  }
  // The pinned questions for the run — or nothing, when there
  // is no pin, it has expired, or any index is outside the
  // test. One message for all of those.
  const pinned = await getWaecPinnedQuestions(userId, sessionKey, indices);
  if (!pinned) return notPartOfThisTest();
  // The view budget, for a student without an active
  // subscription, checked in request order and recorded
  // nowhere: the stems the budget allows are served, the rest
  // are refused entries. A subscriber is never checked.
  let allowed: Set<number> | null = null;
  if (!(await hasActiveSubscription(userId))) {
    const decisions = await recordWaecQuestionRun(userId, sessionKey, indices);
    if (decisions === null) {
      // The pin was there a moment ago and its row is gone now.
      return notPartOfThisTest();
    }
    allowed = new Set(decisions.filter((d) => d.allowed).map((d) => d.index));
  }
  const paper = await loadWaecPaper(pinned.subjectSlug, pinned.year);
  if (!paper) return notPartOfThisTest();
  const byId = new Map(paper.questions.map((q) => [q.id, q]));
  const allowedFound = [];
  const seen = new Set<string>();
  for (const entry of pinned.questions) {
    if (allowed !== null && !allowed.has(entry.index)) continue;
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    const found = byId.get(entry.id);
    if (!found) return notPartOfThisTest();
    allowedFound.push(found);
  }
  // Strip the answers and the solutions, exactly like the
  // single fetch: stems to answer, never the key.
  const clientById = new Map(
    toWaecClientQuestions({ ...paper, questions: allowedFound }).map((q) => [q.id, q]),
  );
  const questions = pinned.questions.map((entry) => {
    if (allowed !== null && !allowed.has(entry.index)) {
      // Past the budget: a refused entry, and no stem at all —
      // a free user never sees an 11th stem by way of a run.
      return { index: entry.index, refused: true };
    }
    return { index: entry.index, question: clientById.get(entry.id) };
  });
  return NextResponse.json(
    { questions },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}

/** Serve one question's stem — the display fetch, or its prefetch. */
async function serveOne(userId: string, sessionKey: string, url: URL) {
  const rawIndex = url.searchParams.get("index") ?? "";
  const isPrefetch = url.searchParams.get("prefetch") === "1";
  // Number("") is 0, so an empty index must be rejected
  // explicitly — it is not index 0.
  const index = rawIndex === "" ? NaN : Number(rawIndex);
  if (!Number.isInteger(index) || index < 0) {
    return NextResponse.json({ error: "Invalid question." }, { status: 400 });
  }
  // The pinned question: the id and paper at this index of
  // this student's own test — or nothing, when there is no pin,
  // it has expired, or the index is outside the test. One
  // message for all of those, so the response never says which
  // of them it was.
  const pinned = await getWaecPinnedQuestion(userId, sessionKey, index);
  if (!pinned) return notPartOfThisTest();
  // The view budget, for a student without an active
  // subscription: the first 10 distinct questions in this test
  // are free to open; the 11th distinct one is refused with a
  // 402 the exam room shows as a subscribe prompt. A prefetch
  // only CHECKS the budget — it never records the view. A
  // display fetch records it before the stem is served, so a
  // refused fetch never leaks the question it asked for.
  // Re-opening a question already viewed is always allowed, and
  // a subscriber is never checked or recorded — no budget at all.
  if (!(await hasActiveSubscription(userId))) {
    const view = isPrefetch
      ? await checkWaecQuestionView(userId, sessionKey, index)
      : await recordWaecQuestionView(userId, sessionKey, index);
    if (view === null) {
      // The pin was there a moment ago and its row is gone now.
      return notPartOfThisTest();
    }
    if (!view.allowed) return viewBudgetRefused();
  }
  const paper = await loadWaecPaper(pinned.subjectSlug, pinned.year);
  if (!paper) return notPartOfThisTest();
  const found = paper.questions.find((q) => q.id === pinned.id);
  if (!found) return notPartOfThisTest();
  // Strip the answer and the solution, exactly like the page
  // used to strip the whole paper: the fetch serves a stem to
  // answer, never the key.
  const [question] = toWaecClientQuestions({
    ...paper,
    questions: [found],
  });
  return NextResponse.json(
    { question },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}
