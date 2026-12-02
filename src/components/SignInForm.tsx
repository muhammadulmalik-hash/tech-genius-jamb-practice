"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";

export default function SignInForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get("next") ?? "/account";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit() {
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/signin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not sign you in.");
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
      {error && (
        <p className="alert alert-error mt-4" role="alert">
          {error}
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
