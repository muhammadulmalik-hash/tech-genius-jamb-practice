import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { hasActiveSubscription } from "@/lib/subscription";
import { freeRetryQuestions } from "@/lib/mistakes";
import type { AssembledExam, ExamQuestion, SubjectSlug } from "@/lib/jamb";

function unavailable() {
  return NextResponse.json(
    { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
    { status: 503 },
  );
}

/**
 * Read one finished attempt back, for retrying the questions the
 * student got wrong. Returns the attempt's questions, answers,
 * mode and title. The attempt must belong to the signed-in student
 * — a missing attempt, or one that belongs to someone else, is a
 * 404, so one student can never read another's session.
 *
 * A subscriber gets the whole saved exam, as before. Anyone else
 * gets ONLY the questions they may retry for free — the wrong
 * ones from their first 10 free answers (or the first 10
 * questions when nothing was answered), the same set as the
 * results review — with the answers subset to match, so the
 * retry room's question/answer alignment is unchanged. The rest
 * of the exam, stems and answer key included, never leaves the
 * server: returning the full saved list here used to hand a
 * free-trial user the whole answer key through this endpoint.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!prisma) return unavailable();
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await params;
  const attempt = await prisma.attempt.findUnique({ where: { id } });
  if (!attempt || attempt.userId !== user.id) {
    return NextResponse.json({ error: "Attempt not found." }, { status: 404 });
  }
  const subscribed = await hasActiveSubscription(user.id);
  const questions = attempt.questions as unknown as ExamQuestion[];
  const answers = attempt.answers as unknown as (number | null)[];
  if (
    !Array.isArray(questions) ||
    !Array.isArray(answers) ||
    answers.length !== questions.length ||
    questions.some(
      (q) =>
        !q ||
        typeof q !== "object" ||
        typeof q.id !== "string" ||
        typeof q.subject !== "string" ||
        typeof q.answer !== "number",
    )
  ) {
    return NextResponse.json(
      { error: "Attempt data is incomplete." },
      { status: 500 },
    );
  }
  if (subscribed) {
    return NextResponse.json({
      id: attempt.id,
      mode: attempt.mode,
      title: attempt.title,
      questions,
      answers,
      subscribed,
    });
  }
  // Rebuild the exam the attempt was taken from, grouped by
  // subject the way it was assembled, so the free-retry set is
  // computed over the same exam the retry room rebuilds.
  const sectionMap = new Map<SubjectSlug, ExamQuestion[]>();
  for (const q of questions) {
    const list = sectionMap.get(q.subject);
    if (list) list.push(q);
    else sectionMap.set(q.subject, [q]);
  }
  const exam: AssembledExam = {
    mode: attempt.mode as "mock" | "practice",
    title: attempt.title,
    durationMin: null,
    sections: [...sectionMap.entries()].map(([subject, qs]) => ({
      subject,
      questions: qs,
    })),
    questions,
  };
  const retryIds = new Set(freeRetryQuestions(exam, answers).map((q) => q.id));
  // Subset the answers with the questions, in the same order —
  // the retry room pairs them by index, so they must stay aligned.
  const kept = questions
    .map((q, i) => ({ question: q, answer: answers[i] }))
    .filter(({ question }) => retryIds.has(question.id));
  return NextResponse.json({
    id: attempt.id,
    mode: attempt.mode,
    title: attempt.title,
    questions: kept.map(({ question }) => question),
    answers: kept.map(({ answer }) => answer),
    subscribed,
  });
}
