import type { Metadata } from "next";
import { Suspense } from "react";
import SignUpForm from "@/components/SignUpForm";

export const metadata: Metadata = {
  title: "Create an Account | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

export default function SignUpPage() {
  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Create your account</h1>
      </div>
      <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-600">
        One account holds your profile, your subscription and your progress. After this you will
        pick your course, then subscribe for ₦3,000 per month.
      </p>
      <div className="max-w-xl">
        <Suspense fallback={<div className="card mt-6"><p className="text-sm text-slate-500">Loading…</p></div>}>
          <SignUpForm />
        </Suspense>
      </div>
    </div>
  );
}
