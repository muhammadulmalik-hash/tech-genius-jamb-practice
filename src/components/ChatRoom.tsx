"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { mergeChatMessages, type ChatMessageView } from "@/lib/chat";

type Message = ChatMessageView;

export default function ChatRoom() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sending, setSending] = useState(false);
  // One message every 10 seconds: after sending (or a server
  // 429), Send stays disabled with a countdown. Typing the
  // next message is still allowed while waiting.
  const [waitSeconds, setWaitSeconds] = useState(0);
  // Older history: button shows while the server says another
  // batch exists before the oldest message on screen.
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Once older history is loaded, the latest-batch poll's
  // hasMore (about messages before the latest 100) must not
  // overwrite the older-history button state.
  const loadedOlderRef = useRef(false);
  const newestIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (waitSeconds <= 0) return;
    const t = setTimeout(() => setWaitSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [waitSeconds]);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/chat", { cache: "no-store" });
      const data = await res.json();
      if (res.ok) {
        // Merge, never replace: older history already loaded
        // stays, new messages arrive, recent deletions vanish.
        setMessages((prev) => mergeChatMessages(prev, data.messages, data.deletedIds ?? []));
        setIsAdmin(Boolean(data.isAdmin));
        if (!loadedOlderRef.current) setHasMoreOlder(Boolean(data.hasMore));
      }
    } catch { /* keep showing what we have; next poll retries */ }
  }, []);

  async function loadOlder() {
    const oldest = messages[0];
    if (!oldest || loadingOlder) return;
    setLoadingOlder(true); setError("");
    const list = listRef.current;
    const prevHeight = list?.scrollHeight ?? 0;
    const prevTop = list?.scrollTop ?? 0;
    try {
      const res = await fetch(`/api/chat?before=${encodeURIComponent(oldest.id)}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not load older messages. Try again.");
      } else {
        loadedOlderRef.current = true;
        setMessages((prev) => mergeChatMessages(prev, data.messages, data.deletedIds ?? []));
        setHasMoreOlder(Boolean(data.hasMore));
        // Keep the student's place: shift scroll by however
        // much taller the list grew above them.
        requestAnimationFrame(() => {
          const el = listRef.current;
          if (el) el.scrollTop = el.scrollHeight - prevHeight + prevTop;
        });
      }
    } catch { setError("Could not load older messages. Check your connection and try again."); }
    setLoadingOlder(false);
  }

  useEffect(() => {
    load();
    // Refresh every 2 seconds so other students' messages (and
    // admin deletions) appear within about 2 seconds. Skip
    // polling while the tab/app is hidden to save data and
    // battery, then load immediately when it becomes visible.
    const t = setInterval(() => { if (!document.hidden) load(); }, 2000);
    const onVisible = () => { if (!document.hidden) load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVisible); };
  }, [load]);

  // Scroll to the bottom on first load and when a genuinely
  // new message arrives — never when older history is prepended
  // or a message is deleted.
  useEffect(() => {
    const newestId = messages[messages.length - 1]?.id ?? null;
    if (newestId && newestId !== newestIdRef.current) {
      newestIdRef.current = newestId;
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages]);

  async function send() {
    const body = draft.trim();
    if (!body || sending || waitSeconds > 0) return;
    setSending(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }) });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not send. Try again.");
        if (typeof data.retryAfterSeconds === "number") setWaitSeconds(data.retryAfterSeconds);
      } else { setDraft(""); setWaitSeconds(10); await load(); }
    } catch { setError("Could not send. Check your connection."); }
    setSending(false);
  }

  async function act(id: string, kind: "delete" | "report") {
    setError(""); setNotice("");
    const res = await fetch(kind === "delete" ? `/api/chat/${id}` : `/api/chat/${id}/report`, { method: kind === "delete" ? "DELETE" : "POST" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setError(data.error ?? "Something went wrong.");
    else { setNotice(kind === "delete" ? "Message deleted." : "Reported. An admin will review it."); await load(); }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-2xl font-extrabold text-tg-blue-deep">Student chatroom</h1>
      <p className="mt-1 text-sm text-slate-600">Talk with other Tech Genius students. Be kind — no links, no phone numbers, no spam. One message every 10 seconds. Report anything wrong and an admin will review it.</p>
      <div ref={listRef} className="mt-4 flex max-h-[60vh] flex-col gap-2 overflow-y-auto rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        {hasMoreOlder && messages.length > 0 && (
          <button onClick={loadOlder} disabled={loadingOlder}
            className="self-center rounded-full bg-slate-100 px-4 py-1.5 text-xs font-semibold text-tg-blue-deep ring-1 ring-slate-200 disabled:opacity-60">
            {loadingOlder ? "Loading older messages…" : "Load older messages"}
          </button>
        )}
        {messages.length === 0 ? <p className="text-sm text-slate-500">No messages yet. Start the conversation.</p> : messages.map((m) => (
          <div key={m.id} className={m.mine ? "self-end" : "self-start"} style={{ maxWidth: "85%" }}>
            <div className={m.mine ? "rounded-2xl rounded-br-sm bg-tg-blue px-3.5 py-2 text-white" : "rounded-2xl rounded-bl-sm bg-slate-100 px-3.5 py-2 text-slate-900"}>
              {!m.mine && <p className="text-xs font-bold text-tg-blue-deep">{m.name}</p>}
              <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>
              <p className={m.mine ? "mt-0.5 text-right text-[11px] text-white/70" : "mt-0.5 text-[11px] text-slate-400"}>
                {new Date(m.createdAt).toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })}
              </p>
            </div>
            <div className={m.mine ? "mt-0.5 text-right" : "mt-0.5"}>
              {(m.mine || isAdmin) && <button onClick={() => act(m.id, "delete")} className="text-[11px] font-semibold text-red-600">Delete</button>}
              {!m.mine && <button onClick={() => act(m.id, "report")} className="ml-2 text-[11px] font-semibold text-slate-500">Report</button>}
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
      {error && <p className="mt-2 text-sm font-semibold text-red-600">{error}</p>}
      {notice && <p className="mt-2 text-sm font-semibold text-emerald-700">{notice}</p>}
      <div className="mt-3 flex gap-2">
        <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") send(); }}
          maxLength={500} placeholder="Write a message…" className="min-w-0 flex-1 rounded-full border border-slate-300 bg-white px-4 py-2.5 text-sm" />
        <button onClick={send} disabled={sending || waitSeconds > 0 || !draft.trim()} className="btn btn-primary btn-sm">{waitSeconds > 0 ? `Wait ${waitSeconds}s` : "Send"}</button>
      </div>
    </div>
  );
}
