"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";

export default function SignUpForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get("next") ?? "/onboarding";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit() {
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        needsVerification?: boolean;
        email?: string;
        emailSent?: boolean;
      };
      if (!res.ok) {
        setError(data.error ?? "Could not create your account.");
        return;
      }
      if (data.needsVerification && data.email) {
        // The account exists but is unverified: the code goes to
        // the email, and entering it finishes the sign-up.
        const params = new URLSearchParams({ email: data.email, next });
        if (data.emailSent === false) params.set("sent", "0");
        router.push(`/verify?${params.toString()}`);
        router.refresh();
        return;
      }
      router.push(next);
      router.refresh();
    } catch {
      setError("Could not create your account — check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="card mt-6">
      <label className="field-label">
        Your name
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Aisha Bello"
          autoComplete="name"
          className="field"
        />
      </label>
      <label className="field-label mt-4">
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
          placeholder="At least 12 characters"
          autoComplete="new-password"
          className="field"
        />
      </label>
      <p className="mt-2 text-xs text-slate-500">
        Your password must be at least 12 characters, and not a common one. It is stored as a
        secure hash, never in plain text. We will send a code to your email to confirm it.
      </p>
      {error && (
        <p className="alert alert-error mt-4" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => void submit()}
        disabled={loading || !name.trim() || !email.trim() || !password}
        className="btn btn-primary mt-4"
      >
        {loading ? "Creating your account…" : "Create account"}
      </button>
      <p className="mt-4 text-sm text-slate-600">
        Already have an account?{" "}
        <Link href={`/signin?next=${encodeURIComponent(next)}`} className="font-bold text-tg-blue underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
