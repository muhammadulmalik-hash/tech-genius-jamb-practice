"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";

export default function VerifyForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const email = searchParams.get("email") ?? "";
  const next = searchParams.get("next") ?? "/onboarding";
  const sent = searchParams.get("sent") ?? "1";
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  async function submit() {
    setError("");
    setNotice("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/verify", {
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
      setLoading(false);
    }
  }

  async function resend() {
    setError("");
    setNotice("");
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

  if (!email) {
    return (
      <div className="card mt-6">
        <p className="text-sm text-slate-600">
          No email address was given.{" "}
          <Link href="/signup" className="font-bold text-tg-blue underline">
            Create an account
          </Link>{" "}
          or{" "}
          <Link href="/signin" className="font-bold text-tg-blue underline">
            sign in
          </Link>
          .
        </p>
      </div>
    );
  }

  return (
    <div className="card mt-6">
      {sent === "0" ? (
        <p className="alert alert-warn" role="alert">
          We could not send the code to {email} — tap “Send a new code” below and try again.
        </p>
      ) : (
        <p className="text-sm text-slate-600">
          We sent a 6-digit code to <strong>{email}</strong>. It expires in 20 minutes.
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
        onClick={() => void submit()}
        disabled={loading || code.length !== 6}
        className="btn btn-primary mt-4"
      >
        {loading ? "Checking…" : "Verify my email"}
      </button>
      <p className="mt-4 text-sm text-slate-600">
        Didn&apos;t get the code?{" "}
        <button
          type="button"
          onClick={() => void resend()}
          disabled={resending}
          className="font-bold text-tg-blue underline"
        >
          {resending ? "Sending…" : "Send a new code"}
        </button>
      </p>
      <p className="mt-2 text-sm text-slate-600">
        Not in your inbox? Check your spam or junk folder — the code sometimes lands there.
      </p>
    </div>
  );
}
