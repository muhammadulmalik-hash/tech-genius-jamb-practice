import type { Metadata } from "next";
import { Suspense } from "react";
import SignInForm from "@/components/SignInForm";
import GoogleSignInButton from "@/components/GoogleSignInButton";
import { isGoogleConfigured } from "@/lib/googleAuth";

export const metadata: Metadata = {
  title: "Sign In | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

export default function SignInPage() {
  const googleEnabled = isGoogleConfigured();
  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Sign in</h1>
      </div>
      <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-600">
        Welcome back — your profile, course and progress are waiting.
      </p>
      <div className="max-w-xl">
        {googleEnabled && (
          <>
            <Suspense fallback={null}>
              <GoogleSignInButton />
            </Suspense>
            <div className="mt-6 flex items-center gap-3 text-xs font-semibold text-slate-400">
              <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
              or continue with email
              <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
            </div>
          </>
        )}
        <Suspense fallback={<div className="card mt-6"><p className="text-sm text-slate-500">Loading…</p></div>}>
          <SignInForm />
        </Suspense>
      </div>
    </div>
  );
}
