"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Centre partner basics (Phase 2, §2.18): create a centre, add a
 * student by email, remove a student, rotate the join code.
 * Dashboard data itself is server-rendered on /centre; this panel
 * only does the small writes. No seats, no payments.
 */
export default function CentrePanel({
  centreId,
  members,
}: {
  centreId: string | null;
  members: { studentId: string; name: string }[];
}) {
  const router = useRouter();
  const [centreName, setCentreName] = useState("");
  const [email, setEmail] = useState("");
  const [joinCode, setJoinCode] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function call(url: string, init: RequestInit): Promise<Record<string, unknown>> {
    const res = await fetch(url, {
      ...init,
      headers: { "content-type": "application/json" },
    });
    const data = (await res.json()) as Record<string, unknown>;
    if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "Something failed.");
    return data;
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!centreId) {
    return (
      <div className="card mt-6">
        <h2 className="section-title">Create your centre</h2>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          Tutorial centres can follow their students&rsquo; practice: who practised this week,
          streaks, projected scores and the cohort&rsquo;s weak topics. You see summaries only —
          never a student&rsquo;s answers or password.
        </p>
        {error && <p className="alert alert-warn mt-3 text-sm">{error}</p>}
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="mb-1 block font-semibold text-slate-600">Centre name</span>
            <input
              className="rounded-xl border border-slate-300 px-3 py-2"
              value={centreName}
              onChange={(e) => setCentreName(e.target.value)}
              placeholder="e.g. Elite Pen Advanced Studies"
              maxLength={80}
            />
          </label>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const data = await call("/api/centre", {
                  method: "POST",
                  body: JSON.stringify({ name: centreName }),
                });
                if (typeof data.joinCode === "string") setJoinCode(data.joinCode);
              })
            }
          >
            Create centre
          </button>
        </div>
        {joinCode && (
          <p className="alert alert-ok mt-3 text-sm">
            Your join code is <strong>{joinCode}</strong> — students enter it at /centre/join.
            It also stays on your centre dashboard, so you can find it any time.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="card mt-6">
      <h2 className="section-title">Manage cohort</h2>
      {message && <p className="alert alert-ok mt-3 text-sm">{message}</p>}
      {error && <p className="alert alert-warn mt-3 text-sm">{error}</p>}
      {joinCode && (
        <p className="alert alert-ok mt-3 text-sm">
          New join code: <strong>{joinCode}</strong> — the old code no longer works. The new
          code is shown on your dashboard above.
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block font-semibold text-slate-600">Add student by email</span>
          <input
            className="rounded-xl border border-slate-300 px-3 py-2"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="student@example.com"
            type="email"
          />
        </label>
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const data = await call("/api/centre/members", {
                method: "POST",
                body: JSON.stringify({ centreId, email }),
              });
              setMessage(`${String(data.studentName ?? "Student")} added to your cohort.`);
              setEmail("");
            })
          }
        >
          Add student
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const data = await call("/api/centre", {
                method: "POST",
                body: JSON.stringify({ rotateCentreId: centreId }),
              });
              if (typeof data.joinCode === "string") setJoinCode(data.joinCode);
            })
          }
        >
          New join code
        </button>
      </div>
      <p className="mt-3 text-sm text-slate-600">
        Students can also join themselves with your join code at /centre/join.
      </p>

      {members.length > 0 && (
        <ul className="mt-4 space-y-2">
          {members.map((m) => (
            <li
              key={m.studentId}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm"
            >
              <strong className="text-tg-blue-deep">{m.name}</strong>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await call("/api/centre/members", {
                      method: "DELETE",
                      body: JSON.stringify({ centreId, studentId: m.studentId }),
                    });
                    setMessage(`${m.name} removed from your cohort view.`);
                  })
                }
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
