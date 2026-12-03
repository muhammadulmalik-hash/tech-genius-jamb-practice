import type { Metadata } from "next";
import { Suspense } from "react";
import VerifyForm from "@/components/VerifyForm";

export const metadata: Metadata = {
  title: "Verify Your Email | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

export default function VerifyPage() {
  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Check your email</h1>
      </div>
      <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-600">
        Enter the 6-digit code we sent you to confirm your email and finish creating your
        account.
      </p>
      <div className="max-w-xl">
        <Suspense fallback={<div className="card mt-6"><p className="text-sm text-slate-500">Loading…</p></div>}>
          <VerifyForm />
        </Suspense>
      </div>
    </div>
  );
}
