"use client";

/**
 * Saturday Mock League page body (Phase 3). Entry form
 * (3 subjects + optional state/centre), one timed attempt
 * with a jump navigator, then raw + improvement boards.
 * No cash prizes — standing is the prize.
 */

import { useCallback, useEffect, useState } from "react";
import { NIGERIAN_STATES } from "@/lib/league";
import { SUBJECTS } from "@/lib/jamb";

interface LeagueStatus {
  leagueId: string;
  phase: "upcoming" | "open" | "closed";
  opensAt: string;
  lastEntryAt: string;
  entries: number;
  capacity: number;
  subscribed: boolean;
  myEntry: { submitted: boolean; score: number | null; improvement: number | null } | null;
}

interface LeagueQuestion {
  id: string;
  subject: string;
  topic: string;
  question: string;
  options: string[];
  image?: string;
}

interface BoardRow {
  rank: number;
  name: string;
  score: number | null;
  improvement: number | null;
  state: string | null;
  centre: string | null;
  isYou: boolean;
}

export default function LeagueClient({ defaultSubjects }: { defaultSubjects: string[] }) {
  const [status, setStatus] = useState<LeagueStatus | null>(null);
  const [picked, setPicked] = useState<string[]>(
    defaultSubjects.filter((s) => s !== "english").slice(0, 3),
  );
  const [state, setState] = useState("");
  const [centre, setCentre] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [questions, setQuestions] = useState<LeagueQuestion[] | null>(null);
  const [deadline, setDeadline] = useState<string | null>(null);
  const [current, setCurrent] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number | null>>({});
  const [result, setResult] = useState<{ score: number; improvement: number | null } | null>(null);
  const [board, setBoard] = useState<"raw" | "improvement">("raw");
  const [rows, setRows] = useState<BoardRow[]>([]);
  const [busy, setBusy] = useState(false);

  const loadStatus = useCallback(async () => {
    const res = await fetch("/api/league");
    if (res.ok) setStatus((await res.json()) as LeagueStatus);
  }, []);

  const loadBoard = useCallback(async (which: "raw" | "improvement") => {
    const res = await fetch(`/api/league/leaderboard?board=${which}`);
    if (res.ok) setRows(((await res.json()) as { rows: BoardRow[] }).rows);
  }, []);

  /* eslint-disable react-hooks/set-state-in-effect -- league status is fetched on mount */
  useEffect(() => {
    void loadStatus();
    void loadBoard("raw");
  }, [loadStatus, loadBoard]);
  /* eslint-enable react-hooks/set-state-in-effect */

  async function enter() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/league/enter", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subjects: picked, state: state || null, centre: centre || null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage(data.error ?? "Entry failed.");
        return;
      }
      setQuestions(data.questions as LeagueQuestion[]);
      setDeadline(data.deadline as string);
      setCurrent(0);
    } catch {
      setMessage("Entry failed — check your connection.");
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!questions || !status) return;
    setBusy(true);
    try {
      const res = await fetch("/api/league/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          leagueId: status.leagueId,
          answers: questions.map((q) => ({ questionId: q.id, chosen: answers[q.id] ?? null })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage(data.error ?? "Submit failed.");
        return;
      }
      setResult({ score: data.score, improvement: data.improvement });
      setQuestions(null);
      void loadStatus();
      void loadBoard(board);
    } catch {
      setMessage("Submit failed — check your connection and try again before time runs out.");
    } finally {
      setBusy(false);
    }
  }

  if (questions) {
    const q = questions[current];
    const answered = questions.filter((x) => answers[x.id] !== undefined && answers[x.id] !== null).length;
    return (
      <div className="mt-6 space-y-4">
        <p className="card text-sm">
          Saturday League · {answered}/{questions.length} answered · ends{" "}
          {deadline ? new Date(deadline).toLocaleTimeString() : ""} · one attempt — submitting closes it.
        </p>
        <div className="card">
          <p className="text-sm font-bold">
            Q{current + 1}/{questions.length} · {q.subject} · {q.topic}
          </p>
          <p className="mt-2 text-sm">{q.question}</p>
          {q.image && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={q.image} alt="Question diagram" className="mt-2 max-w-full" />
          )}
          <div className="mt-3 space-y-1">
            {q.options.map((option, oi) => (
              <label key={oi} className="block text-sm">
                <input
                  type="radio"
                  name={q.id}
                  checked={answers[q.id] === oi}
                  onChange={() => setAnswers((a) => ({ ...a, [q.id]: oi }))}
                />{" "}
                {"ABCD"[oi]}. {option}
              </label>
            ))}
          </div>
          <div className="mt-4 flex gap-2">
            <button className="btn" disabled={current === 0} onClick={() => setCurrent(current - 1)}>Previous</button>
            <button className="btn" disabled={current === questions.length - 1} onClick={() => setCurrent(current + 1)}>Next</button>
          </div>
        </div>
        <div className="card flex flex-wrap gap-1">
          {questions.map((x, i) => (
            <button
              key={x.id}
              className="btn"
              style={answers[x.id] !== undefined && answers[x.id] !== null ? { fontWeight: 800 } : undefined}
              onClick={() => setCurrent(i)}
            >
              {i + 1}
            </button>
          ))}
        </div>
        {message && <p className="card text-sm">{message}</p>}
        <button className="btn btn-primary" disabled={busy} onClick={() => void submit()}>
          Submit league attempt
        </button>
      </div>
    );
  }

  return (
    <div className="mt-6 space-y-4">
      {message && <p className="card text-sm">{message}</p>}
      {result && (
        <p className="card text-sm font-bold">
          League score: {result.score}/400
          {result.improvement !== null
            ? ` · improvement ${result.improvement >= 0 ? "+" : ""}${result.improvement}`
            : ""}
        </p>
      )}
      {status && (
        <div className="card">
          <h2 className="font-bold">Saturday {status.leagueId}</h2>
          <p className="mt-1 text-sm text-slate-600">
            {status.phase === "open"
              ? `Entry is open until ${new Date(status.lastEntryAt).toLocaleTimeString()} WAT.`
              : status.phase === "upcoming"
                ? `Entry opens Saturday 07:00 WAT.`
                : "Entry has closed for this Saturday."}{" "}
            {status.entries}/{status.capacity} entered. Same paper for everyone, shuffled per
            student, one attempt, 2 hours. No cash — top the raw board or the improvement board.
          </p>
          {status.myEntry?.submitted ? (
            <p className="mt-2 text-sm font-bold">
              Your score: {status.myEntry.score}/400
              {status.myEntry.improvement !== null
                ? ` (improvement ${status.myEntry.improvement >= 0 ? "+" : ""}${status.myEntry.improvement})`
                : ""}
            </p>
          ) : status.phase === "open" && status.subscribed ? (
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap gap-2">
                {SUBJECTS.filter((s) => s.slug !== "english").map((s) => (
                  <label key={s.slug} className="text-sm">
                    <input
                      type="checkbox"
                      checked={picked.includes(s.slug)}
                      onChange={(e) =>
                        setPicked((p) =>
                          e.target.checked ? [...p, s.slug].slice(0, 3) : p.filter((x) => x !== s.slug),
                        )
                      }
                    />{" "}
                    {s.name}
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <select value={state} onChange={(e) => setState(e.target.value)}>
                  <option value="">State (optional)</option>
                  {NIGERIAN_STATES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <input
                  value={centre}
                  onChange={(e) => setCentre(e.target.value)}
                  placeholder="Tutorial centre / school (optional)"
                  maxLength={80}
                />
              </div>
              <button className="btn btn-primary" disabled={busy || picked.length !== 3} onClick={() => void enter()}>
                {status.myEntry ? "Resume my attempt" : "Enter the league"}
              </button>
            </div>
          ) : status.phase === "open" ? (
            <p className="mt-2 text-sm">The Saturday League is for subscribers.</p>
          ) : null}
        </div>
      )}
      <div className="card">
        <div className="flex gap-2">
          <button
            className="btn"
            onClick={() => { setBoard("raw"); void loadBoard("raw"); }}
            style={board === "raw" ? { fontWeight: 800 } : undefined}
          >
            Top scores
          </button>
          <button
            className="btn"
            onClick={() => { setBoard("improvement"); void loadBoard("improvement"); }}
            style={board === "improvement" ? { fontWeight: 800 } : undefined}
          >
            Most improved
          </button>
        </div>
        {rows.length === 0 ? (
          <p className="mt-2 text-sm text-slate-600">No submitted scores yet this Saturday.</p>
        ) : (
          <ol className="mt-2 space-y-1 text-sm">
            {rows.map((row) => (
              <li key={row.rank} style={row.isYou ? { fontWeight: 800 } : undefined}>
                {row.rank}. {row.name}
                {row.state ? ` (${row.state})` : ""}
                {row.centre ? ` · ${row.centre}` : ""} — {row.score}/400
                {row.improvement !== null
                  ? ` · ${row.improvement >= 0 ? "+" : ""}${row.improvement}`
                  : ""}
                {row.isYou ? " · you" : ""}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
