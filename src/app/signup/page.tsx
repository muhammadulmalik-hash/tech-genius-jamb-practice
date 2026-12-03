import type { Metadata } from "next";
import { Suspense } from "react";
import SignUpForm from "@/components/SignUpForm";
import GoogleSignInButton from "@/components/GoogleSignInButton";
import { isGoogleConfigured } from "@/lib/googleAuth";

export const metadata: Metadata = {
  title: "Create an Account | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

export default function SignUpPage() {
  const googleEnabled = isGoogleConfigured();
  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Create your account</h1>
      </div>
      <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-600">
        One account holds your profile, your course and your progress. After this we will send a
        code to your email to confirm it — then you will pick your course and start practising.
      </p>
      <div className="max-w-xl">
        {googleEnabled && (
          <>
            <Suspense fallback={null}>
              <GoogleSignInButton />
            </Suspense>
            <div className="mt-6 flex items-center gap-3 text-xs font-semibold text-slate-400">
              <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
              or create an account with email
              <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
            </div>
          </>
        )}
        <Suspense fallback={<div className="card mt-6"><p className="text-sm text-slate-500">Loading…</p></div>}>
          <SignUpForm />
        </Suspense>
      </div>
    </div>
  );
}
