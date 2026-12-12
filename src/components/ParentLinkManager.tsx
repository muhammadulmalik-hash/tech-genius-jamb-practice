"use client";

import { useState } from "react";

interface LinkRow {
  id: string;
  label: string | null;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

/**
 * Parent progress link manager (Phase 2, §2.20) on the account
 * page. The student creates a read-only link, copies it to a
 * parent on WhatsApp, and can revoke it any time. The full link
 * is shown once, at creation — only its hash is stored, so it
 * cannot be shown again later; create a fresh one instead.
 * Parents see sessions, streak, projected movement, weak topics
 * and the countdown — never answers.
 */
export default function ParentLinkManager({
  initialLinks,
}: {
  initialLinks: LinkRow[];
}) {
  const [links, setLinks] = useState<LinkRow[]>(initialLinks);
  const [label, setLabel] = useState("");
  const [freshUrl, setFreshUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    try {
      const res = await fetch("/api/parent-link");
      if (!res.ok) return;
      const data = (await res.json()) as { links: LinkRow[] };
      setLinks(data.links);
    } catch {
      // The card still renders; creating a link will surface errors.
    }
  }

  async function create() {
    setBusy(true);
    setError(null);
    setFreshUrl(null);
    try {
      const res = await fetch("/api/parent-link", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ label: label.trim() || undefined }),
      });
      const data = (await res.json()) as { path?: string; error?: string };
      if (!res.ok || !data.path) throw new Error(data.error ?? "Could not create the link.");
      setFreshUrl(`${window.location.origin}${data.path}`);
      setLabel("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create the link — please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/parent-link", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) throw new Error("Could not revoke that link.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not revoke that link — please try again.");
    } finally {
      setBusy(false);
    }
  }

  const live = links.filter((l) => !l.revokedAt && new Date(l.expiresAt) > new Date());

  return (
    <div className="card mt-6">
      <h2 className="section-title">Parent progress link</h2>
      <p className="mt-3 text-sm leading-relaxed text-slate-600">
        Share your progress with a parent or guardian — sessions, streak, projected score
        and weak topics, never your answers. Loved ones can also activate or extend your
        subscription for you from that link. Revoke any time; links expire after 90 days.
      </p>

      {freshUrl && (
        <div className="alert alert-ok mt-3">
          <p className="text-sm font-bold">Copy this link now — it is shown only once:</p>
          <p className="mt-1 break-all text-sm">{freshUrl}</p>
          <a
            className="btn btn-secondary btn-sm mt-2"
            href={`https://wa.me/?text=${encodeURIComponent(`My Tech Genius JAMB Practice progress: ${freshUrl}`)}`}
            target="_blank"
            rel="noreferrer"
          >
            Send on WhatsApp
          </a>
        </div>
      )}
      {error && <p className="alert alert-warn mt-3 text-sm">{error}</p>}

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block font-semibold text-slate-600">Label (optional)</span>
          <input
            className="rounded-xl border border-slate-300 px-3 py-2"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Mummy"
            maxLength={60}
          />
        </label>
        <button type="button" className="btn btn-primary" onClick={create} disabled={busy}>
          Create parent link
        </button>
      </div>

      {live.length > 0 && (
        <ul className="mt-4 space-y-2">
          {live.map((l) => (
            <li
              key={l.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-4 py-3 text-sm"
            >
              <span>
                <strong className="text-tg-blue-deep">{l.label ?? "Parent link"}</strong>{" "}
                <span className="text-slate-500">
                  · expires{" "}
                  {new Date(l.expiresAt).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                </span>
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => revoke(l.id)}
                disabled={busy}
              >
                Revoke
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
