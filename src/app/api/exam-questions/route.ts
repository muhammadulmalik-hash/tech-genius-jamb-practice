import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getPinnedQuestion } from "@/lib/examSession";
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
 * only while signed in. A student who clicks through every
 * question one by one can eventually see each stem that way —
 * that is the residual exposure, and it is stated in the exam
 * room: the page data at load holds no stems at all.
 */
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
