import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getQuestionBatch, hasActiveSubscription } from "@/lib/subscription";
import { freeRetryQuestions } from "@/lib/mistakes";
import { loadAllBanks, QUESTION_BATCH_COUNT } from "@/lib/questions";
import { practiceSubjectBySlug, type AssembledExam, type ExamQuestion, type SubjectSlug } from "@/lib/jamb";

function unavailable() {
  return NextResponse.json(
    { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
    { status: 503 },
  );
}

/**
 * Read one synced offline-pack attempt back, for retrying the
 * questions the student got wrong online — the offline twin of
 * GET /api/attempts/[id], returning the same shape so the same
 * Retry mistakes button and retry room serve both. The attempt
 * must belong to the signed-in student; anyone else gets a 404.
 *
 * The pack's questions are rebuilt server-side from the banks:
 * the download row's question list when it still exists, else
 * just the answered questions (the download row is deleted when
 * the pack is deleted or expires, and the synced answers are
 * what retry needs). Answers align to the question list, null
 * where unanswered.
 *
 * A subscriber gets the whole pack. Anyone else gets ONLY the
 * wrong ones from their first 10 free answers, exactly like an
 * online session — the rest of the pack, answer key included,
 * never leaves the server.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!prisma) return unavailable();
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { id } = await params;
  const attempt = await prisma.offlinePackAttempt.findUnique({ where: { id } });
  if (!attempt || attempt.userId !== user.id) {
    return NextResponse.json({ error: "Attempt not found." }, { status: 404 });
  }
  const download = await prisma.offlinePackDownload.findUnique({
    where: { id: attempt.packDownloadId },
  });

  const savedAnswers = Array.isArray(attempt.answers)
    ? (attempt.answers as { questionId?: unknown; chosen?: unknown }[])
    : [];
  const chosenById = new Map<string, number | null>();
  for (const a of savedAnswers) {
    if (a && typeof a.questionId === "string") {
      chosenById.set(
        a.questionId,
        typeof a.chosen === "number" ? a.chosen : null,
      );
    }
  }
  const packIds = Array.isArray(download?.questionIds)
    ? (download.questionIds as unknown[]).filter(
        (x): x is string => typeof x === "string",
      )
    : [];
  const questionIds = packIds.length > 0 ? packIds : [...chosenById.keys()];
  if (questionIds.length === 0) {
    return NextResponse.json(
      { error: "Attempt data is incomplete." },
      { status: 500 },
    );
  }

  // Look the questions up in the pack's own set first; when the
  // download row is gone its set is unknown, so the student's
  // current set leads and the other set fills any gaps.
  const preferredBatch = download?.batch ?? (await getQuestionBatch(user.id));
  const batches = [
    preferredBatch,
    ...Array.from({ length: QUESTION_BATCH_COUNT }, (_, i) => i + 1).filter(
      (b) => b !== preferredBatch,
    ),
  ];
  const byId = new Map<string, ExamQuestion>();
  for (const batch of batches) {
    if (questionIds.every((qid) => byId.has(qid))) break;
    const banks = await loadAllBanks(batch);
    for (const [slug, bank] of Object.entries(banks)) {
      for (const q of bank) {
        if (!byId.has(q.id)) {
          byId.set(q.id, { ...q, subject: slug as SubjectSlug });
        }
      }
    }
  }
  const questions = questionIds
    .map((qid) => byId.get(qid))
    .filter((q): q is ExamQuestion => Boolean(q));
  if (questions.length === 0) {
    return NextResponse.json(
      { error: "Attempt data is incomplete." },
      { status: 500 },
    );
  }
  const answers = questions.map((q) => chosenById.get(q.id) ?? null);

  const subjectName = download
    ? (practiceSubjectBySlug(download.subject)?.name ?? download.subject)
    : null;
  const title =
    download?.kind === "full-mock"
      ? "Full mock session"
      : download?.topic
        ? `${subjectName} — ${download.topic}`
        : subjectName
          ? `${subjectName} pack`
          : "Offline pack";
  const mode = download?.kind === "full-mock" ? "mock" : "practice";
  const subscribed = await hasActiveSubscription(user.id);
  if (subscribed) {
    return NextResponse.json({ id: attempt.id, mode, title, questions, answers, subscribed });
  }
  const sectionMap = new Map<SubjectSlug, ExamQuestion[]>();
  for (const q of questions) {
    const list = sectionMap.get(q.subject);
    if (list) list.push(q);
    else sectionMap.set(q.subject, [q]);
  }
  const exam: AssembledExam = {
    mode,
    title,
    durationMin: null,
    sections: [...sectionMap.entries()].map(([subject, qs]) => ({
      subject,
      questions: qs,
    })),
    questions,
  };
  const retryIds = new Set(freeRetryQuestions(exam, answers).map((q) => q.id));
  const kept = questions
    .map((q, i) => ({ question: q, answer: answers[i] }))
    .filter(({ question }) => retryIds.has(question.id));
  return NextResponse.json({
    id: attempt.id,
    mode,
    title,
    questions: kept.map(({ question }) => question),
    answers: kept.map(({ answer }) => answer),
    subscribed,
  });
}
