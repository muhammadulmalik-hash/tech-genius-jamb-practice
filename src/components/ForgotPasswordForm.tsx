"use client";

import { useState } from "react";
import Link from "next/link";

export default function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit() {
    setError("");
    setMessage("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not send the reset email.");
        return;
      }
      setMessage(data.message ?? "If an account exists for that email, a reset email was sent.");
    } catch {
      setError("Could not send the reset email — check your connection and try again.");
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
      <p className="mt-2 text-xs text-slate-500">
        We will send a link to choose a new password. The link expires in an hour and can only
        be used once.
      </p>
      {error && (
        <p className="alert alert-error mt-4" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="alert alert-ok mt-4" role="status">
          {message}
        </p>
      )}
      <button
        type="button"
        onClick={() => void submit()}
        disabled={loading || !email.trim()}
        className="btn btn-primary mt-4"
      >
        {loading ? "Sending…" : "Send reset link"}
      </button>
      <p className="mt-4 text-sm text-slate-600">
        Remembered it?{" "}
        <Link href="/signin" className="font-bold text-tg-blue underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
