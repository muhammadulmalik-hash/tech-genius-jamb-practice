"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";

export default function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  async function submit() {
    setError("");
    if (password !== confirm) {
      setError("The two passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not reset your password.");
        return;
      }
      setDone(true);
    } catch {
      setError("Could not reset your password — check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  if (!token) {
    return (
      <div className="card mt-6">
        <p className="text-sm text-slate-600">
          This reset link is incomplete.{" "}
          <Link href="/forgot-password" className="font-bold text-tg-blue underline">
            Ask for a new one
          </Link>
          .
        </p>
      </div>
    );
  }

  if (done) {
    return (
      <div className="card mt-6">
        <p className="alert alert-ok" role="status">
          Your password has been changed. You have been signed out everywhere — sign in with your
          new password.
        </p>
        <p className="mt-4 text-sm text-slate-600">
          <Link href="/signin" className="font-bold text-tg-blue underline">
            Sign in
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="card mt-6">
      <label className="field-label">
        New password
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="At least 12 characters"
          autoComplete="new-password"
          className="field"
        />
      </label>
      <label className="field-label mt-4">
        Repeat new password
        <input
          type="password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          placeholder="Repeat your new password"
          autoComplete="new-password"
          className="field"
        />
      </label>
      <p className="mt-2 text-xs text-slate-500">
        Your password must be at least 12 characters, and not a common one.
      </p>
      {error && (
        <p className="alert alert-error mt-4" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => void submit()}
        disabled={loading || !password || !confirm}
        className="btn btn-primary mt-4"
      >
        {loading ? "Changing your password…" : "Change my password"}
      </button>
    </div>
  );
}
