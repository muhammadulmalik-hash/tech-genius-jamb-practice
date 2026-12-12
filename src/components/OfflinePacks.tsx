"use client";

/**
 * Offline packs page body (Phase 3, web/PWA version).
 * Download a small pack, answer it with no data, sync when
 * data returns. Packs auto-delete at expiry (listPacks
 * prunes on read); the size is shown before the pack is kept
 * and on every saved pack.
 */

import { useCallback, useEffect, useState } from "react";
import { formatPackSize, type OfflinePack } from "@/lib/offlinePack";
import {
  deletePack,
  listPacks,
  listQueuedAttempts,
  queueAttempt,
  removeQueuedAttempt,
  savePack,
} from "@/lib/offlinePackStore";

interface Catalogue {
  configured: boolean;
  subscribed: boolean;
  livePacks: number;
  livePackCap: number;
  subjects: { slug: string; name: string }[];
  mySubjects?: { slug: string; name: string }[];
  topics: string[] | null;
  freePack: { subjectName: string; topic: string | null; questionCap: number; expiresAt: string };
}

export default function OfflinePacks({ userId }: { userId: string }) {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [packs, setPacks] = useState<OfflinePack[]>([]);
  const [queued, setQueued] = useState(0);
  const [subject, setSubject] = useState("biology");
  const [topic, setTopic] = useState("");
  const [group, setGroup] = useState(1);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState<OfflinePack | null>(null);
  const [answers, setAnswers] = useState<Record<string, number | null>>({});
  const [result, setResult] = useState<string | null>(null);

  const refreshLocal = useCallback(() => {
    setPacks(listPacks(userId));
    setQueued(listQueuedAttempts().length);
  }, [userId]);

  const loadCatalogue = useCallback(async (forSubject?: string) => {
    const qs = forSubject ? `?subject=${encodeURIComponent(forSubject)}` : "";
    const res = await fetch(`/api/offline-packs${qs}`);
    if (res.ok) setCatalogue((await res.json()) as Catalogue);
  }, []);

  /* eslint-disable react-hooks/set-state-in-effect -- local packs live in localStorage, client-only */
  useEffect(() => {
    refreshLocal();
    void loadCatalogue(subject);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  async function download(body: Record<string, unknown>) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/offline-packs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage(data.error ?? "That pack could not be downloaded.");
        return;
      }
      const pack = data.pack as OfflinePack;
      try {
        const images = [...new Set(pack.questions.map((q) => q.image).filter(Boolean))] as string[];
        if (images.length && "caches" in window) {
          const cache = await caches.open("tg-jamb-shell-v3");
          await Promise.allSettled(images.map((src) => cache.add(src)));
        }
      } catch { /* diagrams retry online; questions still saved */ }
      if (!savePack(pack)) {
        setMessage("Your phone storage is full — delete an old pack and try again.");
        return;
      }
      setMessage(`Saved “${pack.title}” (${data.sizeLabel}). It works offline until ${new Date(pack.manifest.expiresAt).toLocaleDateString()}.`);
      refreshLocal();
      void loadCatalogue(subject);
    } catch {
      setMessage("Download failed — check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function syncQueue() {
    setBusy(true);
    let synced = 0;
    for (const attempt of listQueuedAttempts()) {
      try {
        const res = await fetch("/api/offline-packs/sync", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(attempt),
        });
        if (res.ok) {
          removeQueuedAttempt(attempt.clientAttemptId);
          synced++;
        }
      } catch {
        break; // still offline — keep the queue
      }
    }
    setMessage(synced > 0 ? `Synced ${synced} offline attempt${synced === 1 ? "" : "s"}.` : "Nothing synced yet — try when you have data.");
    refreshLocal();
    setBusy(false);
  }

  function finishPack() {
    if (!active) return;
    const correct = active.questions.filter((q) => answers[q.id] === q.answer).length;
    const attempt = {
      clientAttemptId: `${active.manifest.packId}:${Date.now()}`,
      packId: active.manifest.packId,
      manifest: active.manifest,
      signature: active.signature,
      answeredAt: new Date().toISOString(),
      answers: active.questions.map((q) => ({ questionId: q.id, chosen: answers[q.id] ?? null })),
    };
    queueAttempt(attempt);
    setResult(`You scored ${correct}/${active.questions.length}. Answers are queued and will sync when you have data.`);
    refreshLocal();
    void syncQueue();
  }

  if (active) {
    return (
      <div className="mt-6 space-y-4">
        <button className="btn" onClick={() => { setActive(null); setResult(null); setAnswers({}); }}>
          ← Back to packs
        </button>
        <h2 className="text-lg font-bold">{active.title}</h2>
        {active.questions.map((q, i) => (
          <div key={q.id} className="card">
            <p className="text-sm font-bold">Q{i + 1}. {q.question}</p>
            <div className="mt-2 space-y-1">
              {q.options.map((option, oi) => (
                <label key={oi} className="block text-sm">
                  <input
                    type="radio"
                    name={q.id}
                    checked={answers[q.id] === oi}
                    onChange={() => setAnswers((a) => ({ ...a, [q.id]: oi }))}
                  />{" "}
                  {"ABCD"[oi]}. {option}
                  {result && oi === q.answer ? " ✓" : ""}
                </label>
              ))}
            </div>
            {result && q.explanation && <p className="mt-2 text-sm text-slate-600">{q.explanation}</p>}
          </div>
        ))}
        {result ? <p className="card text-sm font-bold">{result}</p> : (
          <button className="btn btn-primary" onClick={finishPack}>Finish and queue for sync</button>
        )}
      </div>
    );
  }

  return (
    <div className="mt-6 space-y-4">
      {message && <p className="card text-sm">{message}</p>}
      {catalogue && !catalogue.configured && (
        <p className="card text-sm">Offline packs are not switched on yet.</p>
      )}
      {catalogue && (
        <div className="card">
          <h2 className="font-bold">This week&apos;s free pack</h2>
          <p className="mt-1 text-sm text-slate-600">
            {catalogue.freePack.subjectName} — {catalogue.freePack.topic ?? "coming soon"} · up to{" "}
            {catalogue.freePack.questionCap} questions · expires{" "}
            {new Date(catalogue.freePack.expiresAt).toLocaleDateString()}
          </p>
          <button className="btn btn-primary mt-3" disabled={busy} onClick={() => void download({ kind: "free-rotating" })}>
            Download free pack
          </button>
        </div>
      )}
      {catalogue?.subscribed && (
        <div className="card">
          <h2 className="font-bold">Subscriber packs</h2>
          <p className="mt-1 text-sm text-slate-600">
            A topic pack (up to 20 questions), one mock section (up to 40), or a full mock
            session — Use of English plus your 3 selected subjects, 180 questions, 2 hours.
            You have {catalogue.livePacks}/{catalogue.livePackCap} live packs. Packs expire with
            your subscription plus 7 days&apos; grace, then delete themselves.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <select
              value={subject}
              onChange={(e) => { setSubject(e.target.value); setTopic(""); void loadCatalogue(e.target.value); }}
            >
              {catalogue.subjects.map((s) => (
                <option key={s.slug} value={s.slug}>{s.name}</option>
              ))}
            </select>
            <select value={topic} onChange={(e) => setTopic(e.target.value)}>
              <option value="">Choose a topic…</option>
              {(catalogue.topics ?? []).map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <button
              className="btn btn-primary"
              disabled={busy || !topic}
              onClick={() => void download({ kind: "topic", subject, topic })}
            >
              Download topic pack
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="text-sm">
              Mock group{" "}
              <select value={group} onChange={(e) => setGroup(Number(e.target.value))}>
                {[1, 2, 3, 4, 5, 6, 7].map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </label>
            <button
              className="btn"
              disabled={busy}
              onClick={() => void download({ kind: "mock-section", subject, group })}
            >
              Download mock-section pack
            </button>
          </div>
          <div className="mt-4 rounded-xl bg-slate-50 p-3">
            <p className="text-sm font-bold">Full mock session (180 questions · 2 hours)</p>
            <p className="mt-1 text-sm text-slate-600">
              {(catalogue.mySubjects ?? []).map((x) => x.name).join(" · ") || "Use of English + your 3 selected subjects"}
            </p>
            <button
              className="btn btn-primary mt-2"
              disabled={busy}
              onClick={() => void download({ kind: "full-mock", group })}
            >
              Download full mock
            </button>
          </div>
        </div>
      )}
      <div className="card">
        <h2 className="font-bold">On this device</h2>
        {packs.length === 0 ? (
          <p className="mt-1 text-sm text-slate-600">No packs downloaded yet.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {packs.map((pack) => (
              <li key={pack.manifest.packId} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-bold">{pack.title}</span>
                <span>{pack.questions.length} questions · {formatPackSize(pack.sizeBytes)} · expires {new Date(pack.manifest.expiresAt).toLocaleDateString()}</span>
                <button className="btn btn-primary" onClick={() => setActive(pack)}>Practise offline</button>
                <button className="btn" onClick={() => { deletePack(pack.manifest.packId); refreshLocal(); }}>Delete</button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-sm text-slate-600">
          {queued} attempt{queued === 1 ? "" : "s"} waiting to sync.
        </p>
        <button className="btn mt-2" disabled={busy || queued === 0} onClick={() => void syncQueue()}>
          Sync now
        </button>
      </div>
    </div>
  );
}
