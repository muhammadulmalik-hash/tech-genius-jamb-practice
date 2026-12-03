import type { Metadata } from "next";
import { Suspense } from "react";
import ResetPasswordForm from "@/components/ResetPasswordForm";

export const metadata: Metadata = {
  title: "Reset Password | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

export default function ResetPasswordPage() {
  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Choose a new password</h1>
      </div>
      <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-600">
        Your new password signs you in everywhere — your old sessions end at once.
      </p>
      <div className="max-w-xl">
        <Suspense fallback={<div className="card mt-6"><p className="text-sm text-slate-500">Loading…</p></div>}>
          <ResetPasswordForm />
        </Suspense>
      </div>
    </div>
  );
}
