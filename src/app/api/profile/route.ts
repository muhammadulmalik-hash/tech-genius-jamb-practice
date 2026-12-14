import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { findCourse, validateChosenSubjects } from "@/lib/courses";
import { loadCourses } from "@/lib/courses.server";

function unavailable() {
  return NextResponse.json(
    { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
    { status: 503 },
  );
}

/**
 * Save the student's aspiration profile: course and the JAMB
 * subjects to practise. The subjects must be ones with a question
 * bank (the 26 subjects); a course whose combination includes a
 * subject with no bank yet is shown as unavailable in onboarding,
 * and the student picks replacements here instead. Course is free
 * text — the course table covers 281 courses, so a course outside
 * it is still savable with manually picked subjects.
 *
 * When the course is in the table, the choice is validated against
 * its slots: each non-English subject must be the slot's default or
 * one of the slot's listed JAMB-accepted alternatives — a subject
 * that is not an option for any slot is rejected.
 */
export async function POST(request: Request) {
  if (!prisma) return unavailable();
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const data = body as { course?: unknown; jambSubjects?: unknown };
  const course = typeof data.course === "string" ? data.course.trim() : "";
  const jambSubjects = Array.isArray(data.jambSubjects)
    ? data.jambSubjects.filter((s): s is string => typeof s === "string")
    : [];
  const courses = await loadCourses();
  const entry = course ? findCourse(courses, course) : undefined;
  const problem = validateChosenSubjects(entry, jambSubjects);
  if (problem) {
    return NextResponse.json({ error: problem }, { status: 400 });
  }
  await prisma.user.update({
    where: { id: user.id },
    data: {
      // A course from the table is stored under its exact listed
      // name (typed casing variants display the same everywhere);
      // an unlisted course is stored exactly as typed; blank is
      // null, which every display renders as "Not set".
      course: entry ? entry.course : course || null,
      jambSubjects,
    },
  });
  return NextResponse.json({ ok: true });
}

/** Name + profile-picture state for the score card. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const row = prisma ? await prisma.user.findUnique({ where:{id:user.id}, select:{profilePictureUpdatedAt:true} }) : null;
  return NextResponse.json({ name:user.name, hasPicture:Boolean(row?.profilePictureUpdatedAt), pictureUpdatedAt:row?.profilePictureUpdatedAt?.toISOString() ?? null });
}
