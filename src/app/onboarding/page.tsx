import type { Metadata } from "next";
import OnboardingForm from "@/components/OnboardingForm";
import { loadCourses } from "@/lib/courses.server";
import { requireUser } from "@/lib/gating";

export const metadata: Metadata = {
  title: "Your Course | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

export default async function OnboardingPage() {
  const user = await requireUser("/onboarding");
  const courses = await loadCourses();
  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Which course do you want to study?</h1>
      </div>
      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-slate-600">
        {courses.length > 0 ? (
          <>
            Pick your aspiring course and we show you the minimum score to beat for it, the
            compulsory O-level subjects and the JAMB subject combination — then set up your
            practice subjects automatically. {courses.length} courses listed. If yours is not
            listed yet, pick your subjects manually.
          </>
        ) : (
          <>
            Course data is still being loaded. Pick your JAMB subjects manually for now — you can
            set your course later from your account.
          </>
        )}
      </p>
      <OnboardingForm
        courses={courses}
        current={{
          course: user.course,
          jambSubjects: user.jambSubjects,
        }}
      />
    </div>
  );
}
