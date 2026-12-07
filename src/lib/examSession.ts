/**
 * The pinned exam — server only.
 *
 * When a mock or practice test first starts, the page assembles
 * the exam exactly as it always has (see src/lib/jamb:
 * assembleMockAvailable / assemblePractice, with the batch
 * rotation, the group cycling and the shuffle inside each
 * subject — none of that is changed here) and then PINS it: the
 * ordered question ids, per section, with the batch they came
 * from, are written to one ExamSession row for this student and
 * this sessionKey. Every later visit to the same test — a
 * refresh, or the return from paying — reads the pin back
 * instead of assembling again, so the student always gets the
 * same batch, the same group and the same shuffled order: the
 * pin records what the assembly produced, it never re-runs it.
 *
 * The exam room then fetches each question's stem from
 * GET /api/exam-questions by its index into the pin. The fetch
 * can only ever serve a question from this student's own pinned
 * exam, at an index inside it — there is no way to ask for a
 * question by id, so the endpoint cannot be used to enumerate
 * the bank, and a question from another set, group or test is
 * never served.
 *
 * Pins live 30 days (one subscription month, one sign-in
 * session). An expired pin is treated as no pin: the next visit
 * pins a fresh exam, exactly as a first visit does.
 */

import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import type { AssembledExam, SubjectSlug } from "./jamb";
import {
  shellFromAssembledExam,
  shellIsValid,
  shellTotalQuestions,
  type ExamShell,
  type ExamShellSection,
} from "./examDelivery";

/** A pinned exam lives 30 days from when the test starts. */
export const EXAM_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** The pinned exam, as the server holds it. */
export interface ExamPin {
  userId: string;
  sessionKey: string;
  mode: "mock" | "practice";
  title: string;
  durationMin: number | null;
  subjects: SubjectSlug[];
  sections: ExamShellSection[];
  /** The question set (batch) the exam was assembled from. */
  batch: number;
  expiresAt: Date;
}

/** The shell the browser holds for a pinned exam: ids only. */
export function pinToShell(pin: ExamPin): ExamShell {
  return {
    mode: pin.mode,
    title: pin.title,
    durationMin: pin.durationMin,
    sections: pin.sections.map((s) => ({ subject: s.subject, questionIds: [...s.questionIds] })),
    questionIds: pin.sections.flatMap((s) => s.questionIds),
  };
}

/**
 * The pin for an assembled exam. Pure — no database, no
 * re-assembly: it only records what the assembly produced
 * (the ordered ids, per section) plus the batch they came
 * from, so the batch, the group and the shuffled order the
 * student was first given are exactly what later fetches
 * serve from.
 */
export function pinFromExam(
  userId: string,
  sessionKey: string,
  exam: AssembledExam,
  batch: number,
  now = new Date(),
): ExamPin {
  const shell = shellFromAssembledExam(exam);
  return {
    userId,
    sessionKey,
    mode: shell.mode,
    title: shell.title,
    durationMin: shell.durationMin,
    subjects: shell.sections.map((s) => s.subject),
    sections: shell.sections,
    batch,
    expiresAt: new Date(now.getTime() + EXAM_SESSION_TTL_MS),
  };
}

/**
 * Read a stored pin back into shape, or null when the row is
 * missing, expired, or does not hold a usable shell. A stored
 * pin is never trusted blindly: the sections are validated
 * exactly like a shell from anywhere else (see shellIsValid),
 * and the stored subjects must be the section subjects in
 * order — otherwise the row is treated as no pin at all.
 */
export function pinFromRow(
  row: {
    userId: unknown;
    sessionKey: unknown;
    mode: unknown;
    title: unknown;
    durationMin: unknown;
    subjects: unknown;
    sections: unknown;
    batch: unknown;
    expiresAt: unknown;
  },
  now = new Date(),
): ExamPin | null {
  if (typeof row.userId !== "string" || !row.userId) return null;
  if (typeof row.sessionKey !== "string" || !row.sessionKey) return null;
  if (!(row.expiresAt instanceof Date) || row.expiresAt.getTime() <= now.getTime()) return null;
  if (typeof row.batch !== "number" || !Number.isInteger(row.batch) || row.batch < 1) return null;
  if (!Array.isArray(row.subjects) || row.subjects.some((s) => typeof s !== "string")) {
    return null;
  }
  const shell = {
    mode: row.mode,
    title: row.title,
    durationMin: row.durationMin,
    sections: row.sections,
    questionIds: Array.isArray(row.sections)
      ? (row.sections as { questionIds?: unknown }[]).flatMap((s) =>
          Array.isArray(s?.questionIds) ? (s.questionIds as unknown[]) : [],
        )
      : [],
  };
  if (!shellIsValid(shell)) return null;
  if (
    shell.sections.length !== row.subjects.length ||
    shell.sections.some((s, i) => s.subject !== (row.subjects as string[])[i])
  ) {
    return null;
  }
  return {
    userId: row.userId,
    sessionKey: row.sessionKey,
    mode: shell.mode,
    title: shell.title,
    durationMin: shell.durationMin,
    subjects: shell.sections.map((s) => s.subject),
    sections: shell.sections,
    batch: row.batch,
    expiresAt: row.expiresAt,
  };
}

/** The live pin for this student and test, or null when there
 * is none (first visit) or it has expired. Without a database
 * there is nowhere to pin to, so the answer is always null. */
export async function getExamPin(
  userId: string,
  sessionKey: string,
  now = new Date(),
): Promise<ExamPin | null> {
  if (!prisma) return null;
  const row = await prisma.examSession.findUnique({
    where: { userId_sessionKey: { userId, sessionKey } },
  });
  if (!row) return null;
  return pinFromRow(row, now);
}

/**
 * The pin for this test: the stored one when there is one,
 * otherwise a new pin from the exam just assembled — written
 * first, then returned. The exam is assembled by the caller
 * with the existing assembly (batch, group, shuffle all
 * intact); this only records it. A second visit pins nothing
 * new: the stored pin wins, so the batch, group and shuffled
 * order never change mid-test. Two visits racing to pin the
 * same test both get the one row that lands first (the unique
 * key rejects the second write, and the stored pin is read
 * back instead) — never two different exams for one test.
 * Without a database the pin cannot be stored, so the
 * in-memory pin is returned and the question fetches will
 * report the exam as unavailable (see GET /api/exam-questions).
 */
export async function getOrCreateExamPin(
  userId: string,
  sessionKey: string,
  exam: AssembledExam,
  batch: number,
  now = new Date(),
): Promise<ExamPin> {
  const existing = await getExamPin(userId, sessionKey, now);
  if (existing) return existing;
  const pin = pinFromExam(userId, sessionKey, exam, batch, now);
  if (!prisma) return pin;
  try {
    await prisma.examSession.create({
      data: {
        userId: pin.userId,
        sessionKey: pin.sessionKey,
        mode: pin.mode,
        title: pin.title,
        durationMin: pin.durationMin,
        subjects: pin.subjects,
        sections: pin.sections as unknown as Prisma.InputJsonValue,
        batch: pin.batch,
        expiresAt: pin.expiresAt,
      },
    });
  } catch (err) {
    // The unique key fired: another visit pinned this test
    // first. The stored pin is the exam for this test — read
    // it back instead of failing, or the in-memory pin when
    // even the read misses (it cannot differ: the row is there).
    if ((err as { code?: string })?.code === "P2002") {
      return (await getExamPin(userId, sessionKey, now)) ?? pin;
    }
    throw err;
  }
  return pin;
}

/**
 * The question at one index of this student's pinned exam, or
 * null when there is no pin, the pin has expired, or the index
 * is outside it. The caller looks the stem up by this id in
 * the pinned batch's bank — the index is the only thing the
 * browser ever sends, so no question outside the pinned exam
 * can be asked for.
 */
export async function getPinnedQuestion(
  userId: string,
  sessionKey: string,
  index: number,
  now = new Date(),
): Promise<{
  id: string;
  subject: SubjectSlug;
  batch: number;
  mode: "mock" | "practice";
  title: string;
  durationMin: number | null;
} | null> {
  if (!Number.isInteger(index) || index < 0) return null;
  const pin = await getExamPin(userId, sessionKey, now);
  if (!pin) return null;
  if (index >= shellTotalQuestions(pinToShell(pin))) return null;
  let start = 0;
  for (const section of pin.sections) {
    if (index >= start && index < start + section.questionIds.length) {
      return {
        id: section.questionIds[index - start],
        subject: section.subject,
        batch: pin.batch,
        mode: pin.mode,
        title: pin.title,
        durationMin: pin.durationMin,
      };
    }
    start += section.questionIds.length;
  }
  return null;
}
