"use client";

import { useState } from "react";

export default function SubscribeButton({ label, next }: { label: string; next?: string }) {
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function start() {
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/subscribe/initialize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: next ? JSON.stringify({ next }) : undefined,
      });
      const data = (await res.json().catch(() => ({}))) as {
        authorizationUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.authorizationUrl) {
        setError(data.error ?? "Could not start the payment.");
        return;
      }
      window.location.href = data.authorizationUrl;
    } catch {
      setError("Could not start the payment — check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      {error && (
        <p className="alert alert-error mt-4" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => void start()}
        disabled={loading}
        className="btn btn-primary mt-4"
      >
        {loading ? "Starting your payment…" : label}
      </button>
    </div>
  );
}
