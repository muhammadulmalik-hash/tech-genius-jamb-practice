"use client";
import { useState } from "react";
import { NOVEL_PROGRESS_KEY } from "@/lib/novelChapters";

export interface NovelQuizQuestion { id: string; question: string; options: string[] }
type CheckResult = { correct: boolean; answer: number; explanation?: string };

export default function NovelChapterQuiz({
  questions,
  checkAnswer,
}: {
  questions: NovelQuizQuestion[];
  checkAnswer: (id: string, choice: number) => Promise<CheckResult>;
}) {
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [score, setScore] = useState(0);
  const [busy, setBusy] = useState(false);
  const q = questions[index];

  async function pick(choice: number) {
    if (picked !== null || busy || !q) return;
    setBusy(true); setPicked(choice);
    try {
      const r = await checkAnswer(q.id, choice);
      setResult(r);
      if (r.correct) setScore((s) => s + 1);
      try {
        const raw = localStorage.getItem(NOVEL_PROGRESS_KEY);
        const ids = new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
        ids.add(q.id);
        localStorage.setItem(NOVEL_PROGRESS_KEY, JSON.stringify([...ids]));
      } catch { /* ignore */ }
    } finally { setBusy(false); }
  }

  if (!q) {
    return (
      <div className="card mt-6">
        <h2 className="section-title">Chapter complete</h2>
        <p className="mt-2 text-sm">You scored {score} of {questions.length}.</p>
        <button className="btn btn-primary btn-sm mt-3" onClick={() => { setIndex(0); setPicked(null); setResult(null); setScore(0); }}>
          Practise again
        </button>
      </div>
    );
  }
  return (
    <div className="card mt-6">
      <p className="text-sm text-slate-600">Question {index + 1} of {questions.length} · Score {score}</p>
      <p className="mt-2 font-semibold">{q.question}</p>
      <div className="mt-3 space-y-2">
        {q.options.map((opt, i) => (
          <button key={i} disabled={picked !== null || busy} onClick={() => pick(i)}
            className={`btn btn-sm block w-full text-left ${result && i === result.answer ? "btn-primary" : ""}`}>
            {String.fromCharCode(65 + i)}. {opt}
          </button>
        ))}
      </div>
      {result && (
        <div className="mt-3 text-sm">
          <p className="font-semibold">{result.correct ? "Correct." : "Not quite."}</p>
          {result.explanation && <p className="mt-1 text-slate-700">{result.explanation}</p>}
          <button className="btn btn-primary btn-sm mt-3"
            onClick={() => { setIndex(index + 1); setPicked(null); setResult(null); }}>
            {index + 1 === questions.length ? "See result" : "Next question"}
          </button>
        </div>
      )}
    </div>
  );
}
