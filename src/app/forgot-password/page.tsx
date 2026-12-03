import type { Metadata } from "next";
import ForgotPasswordForm from "@/components/ForgotPasswordForm";

export const metadata: Metadata = {
  title: "Forgot Password | Tech Genius JAMB Practice",
  robots: { index: false, follow: false },
};

export default function ForgotPasswordPage() {
  return (
    <div>
      <div className="page-heading-panel">
        <h1 className="page-title">Forgot your password?</h1>
      </div>
      <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-600">
        Enter the email you signed up with and we will send you a link to choose a new password.
      </p>
      <div className="max-w-xl">
        <ForgotPasswordForm />
      </div>
    </div>
  );
}
