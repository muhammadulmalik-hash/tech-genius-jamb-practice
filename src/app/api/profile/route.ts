import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { SUBJECTS } from "@/lib/jamb";

function unavailable() {
  return NextResponse.json(
    { error: "Account storage is not set up yet (DATABASE_URL is missing)." },
    { status: 503 },
  );
}

/**
 * Save the student's aspiration profile: course and the JAMB
 * subjects to practise. The subjects must be ones with a question
 * bank (the 8 launch subjects); a course whose combination
 * includes a subject with no bank yet is shown as unavailable in
 * onboarding, and the student picks replacements here instead.
 * Course is free text — the course table covers 382 courses, so a
 * course outside it is still savable with manually picked subjects.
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
  const known = new Set<string>(SUBJECTS.map((s) => s.slug));
  if (jambSubjects.some((s) => !known.has(s))) {
    return NextResponse.json(
      { error: "Choose subjects from the ones available to practise." },
      { status: 400 },
    );
  }
  if (!jambSubjects.includes("english")) {
    return NextResponse.json(
      { error: "English is compulsory — it must be one of your subjects." },
      { status: 400 },
    );
  }
  if (jambSubjects.length !== 4) {
    return NextResponse.json(
      { error: "Pick English plus 3 other subjects." },
      { status: 400 },
    );
  }
  await prisma.user.update({
    where: { id: user.id },
    data: {
      course: course || null,
      jambSubjects,
    },
  });
  return NextResponse.json({ ok: true });
}
