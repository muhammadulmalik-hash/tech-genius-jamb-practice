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
      router.push(next);
      router.refresh();
    } catch {
      setError("Could not sign you in — check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="card mt-6">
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
      {googleError && !error && (
        <p className="alert alert-error mt-4" role="alert">
          {googleError}
        </p>
      )}
      {error && (
        <p className="alert alert-error mt-4" role="alert">
          {error}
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
      <p className="mt-3 text-xs leading-relaxed text-slate-500">
        One account stays signed in on one device at a time. Signing in here signs you out
        anywhere else.
      </p>
    </div>
  );
}
