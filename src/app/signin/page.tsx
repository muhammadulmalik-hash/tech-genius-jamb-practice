import type { Metadata } from "next";
import { Suspense } from "react";
import SignInForm from "@/components/SignInForm";

export const metadata: Metadata = {
  title: "Sign In | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

export default function SignInPage() {
  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Sign in</h1>
      </div>
      <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-600">
        Welcome back — your profile, subscription and progress are waiting.
      </p>
      <div className="max-w-xl">
        <Suspense fallback={<div className="card mt-6"><p className="text-sm text-slate-500">Loading…</p></div>}>
          <SignInForm />
        </Suspense>
      </div>
    </div>
  );
}
