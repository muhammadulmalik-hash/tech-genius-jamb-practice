import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { getExamPin, pinToShell } from "@/lib/examSession";
import {
  diagnoseLevel,
  parseLevelSubmission,
  type LevelAnswerResult,
} from "@/lib/levelCheck";
import { loadQuestionBank } from "@/lib/questions";
import { marksAtStake, topicBankSizes } from "@/lib/weakTopics";
import {
  LEVEL_CHECK_IP_RULE,
  LEVEL_CHECK_USER_RULE,
  clientIp,
  isBlocked,
  levelCheckIpKey,
  levelCheckUserKey,
  recordHit,
  retryAfterMessage,
} from "@/lib/rateLimit";
import type { SubjectSlug } from "@/lib/jamb";

/**
 * Score the designed first 10 of a level mock and return the
 * diagnosis: a projected score range, the per-subject counts
 * and the weakest topic's name. Aggregates only — no correct
 * answer, no explanation, nothing about any other question in
 * the mock ever leaves the server here.
 *
 * The browser sends the session key and its 10 answers by
 * INDEX into the pinned mock. The server checks the pin is this
 * student's own level mock, that the indices are exactly the
 * diagnostic 10 (parseLevelSubmission — anything beyond the
 * free 10 is refused unscored), and looks each question up in
 * its own banks. Nothing is saved: the mock is still in
 * progress, and finishing it after subscribing saves the real
 * attempt through POST /api/attempts as usual.
 */
export async function POST(request: Request) {
  if (!prisma) {
    return NextResponse.json(
      { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
      { status: 503 },
    );
  }
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const data = body as { sessionKey?: unknown; answers?: unknown };
  if (typeof data.sessionKey !== "string" || !data.sessionKey.startsWith("level:mock:")) {
    return NextResponse.json({ error: "That is not a level check." }, { status: 400 });
  }
  const answers = parseLevelSubmission(data.answers);
  if (!answers) {
    return NextResponse.json(
      { error: "Answer the 10 level-check questions first." },
      { status: 400 },
    );
  }

  const userKey = levelCheckUserKey(user.id);
  const ipKey = levelCheckIpKey(clientIp(request));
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
      { error: `Too many level checks. ${retryAfterMessage(retryAfterSeconds)}` },
      { status: 429 },
    );
  }

  const pin = await getExamPin(user.id, data.sessionKey);
  if (!pin || pin.mode !== "mock" || pin.subjects.length !== 4) {
    return NextResponse.json(
      { error: "That level check is not part of your account." },
      { status: 404 },
    );
  }
  await Promise.all([
    recordHit(userKey, LEVEL_CHECK_USER_RULE),
    recordHit(ipKey, LEVEL_CHECK_IP_RULE),
  ]);

  const shell = pinToShell(pin);
  const banks: Partial<Record<SubjectSlug, Awaited<ReturnType<typeof loadQuestionBank>>>> = {};
  await Promise.all(
    pin.subjects.map(async (slug) => {
      banks[slug] = await loadQuestionBank(slug, pin.batch);
    }),
  );
  const sizes = topicBankSizes(banks);
  const results: LevelAnswerResult[] = [];
  for (const { index, chosen } of answers) {
    const section = pin.sections.find(
      (s, i) =>
        index >= pin.sections.slice(0, i).reduce((n, c) => n + c.questionIds.length, 0) &&
        index <
          pin.sections.slice(0, i + 1).reduce((n, c) => n + c.questionIds.length, 0),
    );
    const id = shell.questionIds[index];
    const question = section
      ? banks[section.subject]?.find((q) => q.id === id)
      : undefined;
    if (!section || !question) {
      return NextResponse.json(
        { error: "That level check could not be scored." },
        { status: 404 },
      );
    }
    results.push({
      index,
      subject: section.subject,
      topic: question.topic,
      correct: chosen === question.answer,
      marksAtStake: marksAtStake(sizes, section.subject, question.topic),
    });
  }

  return NextResponse.json({ ok: true, diagnosis: diagnoseLevel(results) });
}
