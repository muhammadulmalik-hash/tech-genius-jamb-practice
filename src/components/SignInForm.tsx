"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";

export default function SignInForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get("next") ?? "/account";
  // A Google sign-in that came back here carries its reason in
  // ?error= — show it in plain words, next to the form's own errors.
  const googleErrorMessages: Record<string, string> = {
    "google-unavailable": "Google sign-in is not set up yet — sign in with your email instead.",
    "google-cancelled": "Google sign-in was cancelled — sign in with your email instead.",
    "google-state": "That Google sign-in did not finish safely. Please try again.",
    "google-failed": "Google sign-in did not work. Check your connection and try again.",
    "google-unverified":
      "That Google account's email is not verified — verify it with Google first, or sign in with your email.",
    "too-many-attempts": "Too many Google sign-in attempts. Try again in a few minutes.",
    unavailable: "Account storage is not set up yet.",
  };
  const googleError = googleErrorMessages[searchParams.get("error") ?? ""] ?? "";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [needsVerification, setNeedsVerification] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  // Step 2 of sign-in: the 6-digit code sent after the correct
  // password. emailSent is false when the code email could not
  // be sent — the student can ask for a new code below.
  const [needsSigninCode, setNeedsSigninCode] = useState(false);
  const [code, setCode] = useState("");
  const [emailSent, setEmailSent] = useState(true);
  const [verifying, setVerifying] = useState(false);

  async function resendCode() {
    setNotice("");
    setError("");
    setResending(true);
    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not send a new code.");
        return;
      }
      setNotice(data.message ?? "A new code was sent to your email.");
    } catch {
      setError("Could not send a new code — check your connection and try again.");
    } finally {
      setResending(false);
    }
  }

  async function resendSigninCode() {
    setNotice("");
    setError("");
    setResending(true);
    try {
      const res = await fetch("/api/auth/signin/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not send a new code.");
        return;
      }
      setEmailSent(true);
      setNotice(data.message ?? "A new code was sent to your email.");
    } catch {
      setError("Could not send a new code — check your connection and try again.");
    } finally {
      setResending(false);
    }
  }

  async function submit() {
    setError("");
    setNotice("");
    setNeedsVerification(false);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/signin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        needsVerification?: boolean;
        needsSigninCode?: boolean;
        emailSent?: boolean;
      };
      if (!res.ok) {
        if (res.status === 403 && data.needsVerification) {
          setNeedsVerification(true);
          setError(data.error ?? "Please verify your email before signing in.");
        } else {
          setError(data.error ?? "Could not sign you in.");
        }
        return;
      }
      if (data.needsSigninCode) {
        setEmailSent(data.emailSent ?? true);
        setNeedsSigninCode(true);
        return;
      }
      router.push(next);
      router.refresh();
    } catch {
      setError("Could not sign you in — check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  async function submitCode() {
    setError("");
    setNotice("");
    setVerifying(true);
    try {
      const res = await fetch("/api/auth/signin/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, code }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not check the code.");
        return;
      }
      router.push(next);
      router.refresh();
    } catch {
      setError("Could not check the code — check your connection and try again.");
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div className="card mt-6">
      {needsSigninCode ? (
        <>
          {emailSent ? (
            <p className="text-sm text-slate-600">
              We sent a 6-digit code to <strong>{email}</strong>. It expires in 20 minutes.
            </p>
          ) : (
            <p className="alert alert-warn" role="alert">
              We could not send the code to {email} — tap “Send a new code” below and try again.
            </p>
          )}
          <label className="field-label mt-4">
            Verification code
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))}
              placeholder="123456"
              inputMode="numeric"
              autoComplete="one-time-code"
              className="field"
            />
          </label>
          {error && (
            <p className="alert alert-error mt-4" role="alert">
              {error}
            </p>
          )}
          {notice && (
            <p className="alert alert-ok mt-4" role="status">
              {notice}
            </p>
          )}
          <button
            type="button"
            onClick={() => void submitCode()}
            disabled={verifying || code.length !== 6}
            className="btn btn-primary mt-4"
          >
            {verifying ? "Checking…" : "Verify and sign in"}
          </button>
          <p className="mt-4 text-sm text-slate-600">
            Didn&apos;t get the code?{" "}
            <button
              type="button"
              onClick={() => void resendSigninCode()}
              disabled={resending}
              className="font-bold text-tg-blue underline"
            >
              {resending ? "Sending…" : "Send a new code"}
            </button>
          </p>
          <p className="mt-2 text-sm text-slate-600">
            Not in your inbox? Check your spam or junk folder — the code sometimes lands there.
          </p>
          <p className="mt-4 text-sm text-slate-600">
            <button
              type="button"
              onClick={() => {
                setNeedsSigninCode(false);
                setCode("");
                setError("");
                setNotice("");
              }}
              className="font-bold text-tg-blue underline"
            >
              Use a different email or password
            </button>
          </p>
        </>
      ) : (
        <>
          <label className="field-label">
            Email
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              className="field"
            />
          </label>
          <label className="field-label mt-4">
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Your password"
              autoComplete="current-password"
              className="field"
            />
          </label>
          {error && (
            <p className="alert alert-error mt-4" role="alert">
              {error}
            </p>
          )}
          {googleError && !error && (
            <p className="alert alert-error mt-4" role="alert">
              {googleError}
            </p>
          )}
          {needsVerification && (
            <div className="alert alert-warn mt-4" role="alert">
              <p>
                Your email is not verified yet — check your inbox for the 6-digit code, and your
                spam or junk folder if it is not there.
              </p>
              <p className="mt-2">
                <button
                  type="button"
                  onClick={() => void resendCode()}
                  disabled={resending}
                  className="font-bold text-tg-blue underline"
                >
                  {resending ? "Sending…" : "Send a new code"}
                </button>{" "}
                or{" "}
                <Link
                  href={`/verify?email=${encodeURIComponent(email)}&next=${encodeURIComponent(next)}`}
                  className="font-bold text-tg-blue underline"
                >
                  enter the code
                </Link>
                .
              </p>
            </div>
          )}
          {notice && (
            <p className="alert alert-ok mt-4" role="status">
              {notice}
            </p>
          )}
          <button
            type="button"
            onClick={() => void submit()}
            disabled={loading || !email.trim() || !password}
            className="btn btn-primary mt-4"
          >
            {loading ? "Signing you in…" : "Sign in"}
          </button>
          <p className="mt-4 text-sm text-slate-600">
            <Link href="/forgot-password" className="font-bold text-tg-blue underline">
              Forgot your password?
            </Link>
          </p>
          <p className="mt-4 text-sm text-slate-600">
            No account yet?{" "}
            <Link href={`/signup?next=${encodeURIComponent(next)}`} className="font-bold text-tg-blue underline">
              Create one
            </Link>
          </p>
        </>
      )}
      <p className="mt-3 text-xs leading-relaxed text-slate-500">
        One account stays signed in on one device at a time. Signing in here signs you out
        anywhere else.
      </p>
    </div>
  );
}
