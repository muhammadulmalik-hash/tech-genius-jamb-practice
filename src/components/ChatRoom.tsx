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
  const [announcement, setAnnouncement] = useState<string | null>(null);
  const [announcementUpdatedAt, setAnnouncementUpdatedAt] = useState<string | null>(null);
  const [loadedOnce, setLoadedOnce] = useState(false);
  // Highest points already marked read, so the 2-second
  // refresh only posts a mark when something newer shows.
  const markedRef = useRef<{ through: string | null; announcementThrough: string | null }>({
    through: null, announcementThrough: null,
  });
  const [banned, setBanned] = useState<{ reason: string | null } | null>(null);
  // Swipe-to-reply: the message selected for reply, the live
  // swipe offset while sliding, and the briefly highlighted
  // original after tapping a quote.
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [swipe, setSwipe] = useState<{ id: string; dx: number } | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const swipeStartRef = useRef<{ id: string; x: number; y: number } | null>(null);
  const suppressClickRef = useRef(0);
  const replyToRef = useRef<Message | null>(null);
  replyToRef.current = replyTo;
  const [announcementDraft, setAnnouncementDraft] = useState("");
  // Tech Genius Bot session (admin controls only).
  const [bot, setBot] = useState<{ active: boolean; endsAt: string | null } | null>(null);
  const [botDuration, setBotDuration] = useState("60");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Once older history is loaded, the latest-batch poll's
  // hasMore (about messages before the latest 100) must not
  // overwrite the older-history button state.
  const loadedOlderRef = useRef(false);
  const newestIdRef = useRef<string | null>(null);
  // Whether the student is reading at (or near) the bottom of
  // the message list. New messages only auto-scroll then, so
  // reading older history is never yanked away.
  const nearBottomRef = useRef(true);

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
        // If the message being replied to was deleted, drop
        // the reply selection instead of quoting removed text.
        if (replyToRef.current && (data.deletedIds ?? []).includes(replyToRef.current.id)) setReplyTo(null);
        setIsAdmin(Boolean(data.isAdmin));
        if (data.bot) setBot(data.bot);
        setBanned(data.banned ?? null);
        if ("announcement" in data) {
          setAnnouncement(data.announcement?.body ?? null);
          setAnnouncementUpdatedAt(data.announcement?.updatedAt ?? null);
        }
        setLoadedOnce(true);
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

  // Opening the chatroom (and each new message arriving
  // while it is visible) marks read up to what is on screen,
  // clearing the header badge. While the tab/app is hidden
  // nothing is marked; the visibility reload marks it then.
  useEffect(() => {
    if (!loadedOnce || document.hidden) return;
    const through = messages[messages.length - 1]?.createdAt ?? null;
    const marked = markedRef.current;
    const messagesNewer = through !== null && (marked.through === null || through > marked.through);
    const announcementNewer = announcementUpdatedAt !== null &&
      (marked.announcementThrough === null || announcementUpdatedAt > marked.announcementThrough);
    if (!messagesNewer && !announcementNewer && marked.through !== null) return;
    const next = {
      through: through ?? new Date().toISOString(),
      announcementThrough: announcementUpdatedAt,
    };
    markedRef.current = {
      through: messagesNewer || marked.through === null ? next.through : marked.through,
      announcementThrough: announcementNewer ? next.announcementThrough : marked.announcementThrough,
    };
    fetch("/api/chat/unread", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        through: markedRef.current.through,
        ...(markedRef.current.announcementThrough
          ? { announcementThrough: markedRef.current.announcementThrough } : {}),
      }),
    })
      .then(() => window.dispatchEvent(new Event("tg-chat-read")))
      .catch(() => { /* badge clears on the next new message */ });
  }, [messages, announcementUpdatedAt, loadedOnce]);

  // Scroll to the bottom on first load, and when a genuinely
  // new message arrives while the student is near the bottom
  // — never when older history is prepended, a message is
  // deleted, or the student has scrolled up to read history.
  // Scrolls the message list itself, not the page.
  useEffect(() => {
    const newestId = messages[messages.length - 1]?.id ?? null;
    if (newestId && newestId !== newestIdRef.current) {
      const firstLoad = newestIdRef.current === null;
      newestIdRef.current = newestId;
      if (firstLoad || nearBottomRef.current) {
        const list = listRef.current;
        if (list) list.scrollTo({ top: list.scrollHeight, behavior: firstLoad ? "auto" : "smooth" });
      }
    }
  }, [messages]);

  async function pickImage(file: File | null) {
    setError("");
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Only JPG, PNG or WebP images are allowed."); return;
    }
    // Resize/compress on the phone: cap 1600px, JPEG output,
    // which also strips EXIF/location metadata.
    let out: File = file;
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
      if (blob) out = new File([blob], "chat-image.jpg", { type: "image/jpeg" });
    } catch { /* fall back to original; server still validates */ }
    if (out.size > 2 * 1024 * 1024) { setError("Image is too large — choose one under 2 MB."); return; }
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setImageFile(out);
    setImagePreview(URL.createObjectURL(out));
  }
  function clearImage() {
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setImageFile(null); setImagePreview(null);
    if (fileRef.current) fileRef.current.value = "";
  }
  async function saveAnnouncement() {
    const res = await fetch("/api/chat/announcement", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body: announcementDraft }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setError(data.error ?? "Could not save the announcement.");
    else { setAnnouncement(data.announcement?.body ?? null); setAnnouncementDraft(""); setNotice("Announcement published."); }
  }
  async function removeAnnouncement() {
    const res = await fetch("/api/chat/announcement", { method: "DELETE" });
    if (res.ok) { setAnnouncement(null); setNotice("Announcement removed."); }
    else setError("Could not remove the announcement.");
  }

  function startReply(m: Message) {
    if (banned) return;
    setReplyTo(m); setError("");
    inputRef.current?.focus();
  }
  // Slide a message right to reply (WhatsApp-style). Touch/pen
  // only; mouse and keyboard users get the Reply button.
  // touch-action pan-y keeps vertical scrolling working.
  function onSwipeStart(m: Message, e: React.PointerEvent) {
    if (banned || e.pointerType === "mouse") return;
    swipeStartRef.current = { id: m.id, x: e.clientX, y: e.clientY };
  }
  function onSwipeMove(m: Message, e: React.PointerEvent) {
    const start = swipeStartRef.current;
    if (!start || start.id !== m.id) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 12) { swipeStartRef.current = null; setSwipe(null); return; }
    if (dx > 4) setSwipe({ id: m.id, dx: Math.min(dx, 84) });
  }
  function onSwipeEnd(m: Message) {
    const dx = swipe?.id === m.id ? swipe.dx : 0;
    swipeStartRef.current = null; setSwipe(null);
    if (dx >= 56) { suppressClickRef.current = Date.now(); startReply(m); }
  }
  function highlightOriginal(id: string) {
    const el = document.getElementById(`chat-msg-${id}`);
    if (!el) return false;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedId(id);
    setTimeout(() => setHighlightedId((cur) => (cur === id ? null : cur)), 1800);
    return true;
  }
  // Tapping a quote jumps to the original; if it is older than
  // the loaded history, load older batches (up to 10) until it
  // is found, then scroll and highlight it.
  async function jumpToOriginal(quoteId: string) {
    if (!quoteId) return;
    if (highlightOriginal(quoteId)) return;
    let current = messages;
    let more = hasMoreOlder;
    for (let i = 0; i < 10 && more && current.length > 0; i++) {
      try {
        const res = await fetch(`/api/chat?before=${encodeURIComponent(current[0].id)}`, { cache: "no-store" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) break;
        loadedOlderRef.current = true;
        current = mergeChatMessages(current, data.messages, data.deletedIds ?? []);
        more = Boolean(data.hasMore);
        setMessages(current); setHasMoreOlder(more);
        if (current.some((m) => m.id === quoteId)) {
          requestAnimationFrame(() => highlightOriginal(quoteId));
          return;
        }
      } catch { break; }
    }
    setNotice("That original message is too far back to jump to.");
  }

  async function send() {
    const body = draft.trim();
    if ((!body && !imageFile) || sending || waitSeconds > 0) return;
    setSending(true); setError(""); setNotice("");
    try {
      const res = imageFile
        ? await fetch("/api/chat", { method: "POST", body: (() => { const f = new FormData(); f.set("body", body); f.set("image", imageFile); if (replyTo) f.set("replyToId", replyTo.id); return f; })() })
        : await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body, ...(replyTo ? { replyToId: replyTo.id } : {}) }) });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not send. Try again.");
        if (typeof data.retryAfterSeconds === "number") setWaitSeconds(data.retryAfterSeconds);
      } else { setDraft(""); clearImage(); setReplyTo(null); setWaitSeconds(10); await load(); }
    } catch { setError("Could not send. Check your connection."); }
    setSending(false);
  }

  async function controlBot(action: "start" | "stop") {
    setError(""); setNotice("");
    const res = await fetch("/api/chat/bot", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(action === "start"
        ? { action, durationMinutes: botDuration === "until-stopped" ? null : Number(botDuration) }
        : { action }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setError(data.error ?? "Could not control the bot.");
    else {
      setBot(data.bot);
      setNotice(action === "start" ? "Tech Genius Bot session started." : "Tech Genius Bot stopped.");
      await load();
    }
  }

  async function banUser(authorId: string, name: string) {
    const reason = window.prompt(`Ban ${name} from posting in the chatroom? They can still read messages. Reason (optional):`);
    if (reason === null) return;
    setError(""); setNotice("");
    const res = await fetch("/api/chat/ban", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: authorId, reason: reason.trim() || undefined }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setError(data.error ?? "Could not ban that user.");
    else setNotice(`${name} has been banned from posting in the chatroom.`);
  }

  async function act(id: string, kind: "delete" | "report") {
    setError(""); setNotice("");
    const res = await fetch(kind === "delete" ? `/api/chat/${id}` : `/api/chat/${id}/report`, { method: kind === "delete" ? "DELETE" : "POST" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setError(data.error ?? "Something went wrong.");
    else { setNotice(kind === "delete" ? "Message deleted." : "Reported. An admin will review it."); await load(); }
  }

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      <h1 className="shrink-0 text-2xl font-extrabold text-tg-blue-deep">Student chatroom</h1>
      <p className="mt-1 shrink-0 text-sm text-slate-600">Talk with other Tech Genius students. Be kind — no links, no phone numbers, no spam.</p>
      {announcement && (
        <div className="mt-3 shrink-0 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
          <p className="text-xs font-extrabold uppercase tracking-wide text-amber-700">Announcement</p>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm font-semibold text-slate-900">{announcement}</p>
          {isAdmin && <button onClick={removeAnnouncement} className="mt-2 text-[11px] font-semibold text-red-600">Remove announcement</button>}
        </div>
      )}
      {isAdmin && (
        <div className="mt-3 flex shrink-0 gap-2">
          <input value={announcementDraft} onChange={(e) => setAnnouncementDraft(e.target.value)} maxLength={500}
            placeholder="Admin: write a chatroom announcement…" className="min-w-0 flex-1 rounded-full border border-amber-300 bg-white px-4 py-2 text-sm" />
          <button onClick={saveAnnouncement} disabled={!announcementDraft.trim()} className="btn btn-primary btn-sm">Publish</button>
        </div>
      )}
      {isAdmin && (
        <div className="mt-3 flex shrink-0 flex-wrap items-center gap-2 rounded-2xl bg-emerald-50 px-3 py-2 ring-1 ring-emerald-200">
          <span className="text-xs font-extrabold uppercase tracking-wide text-emerald-700">Tech Genius Bot</span>
          <span className="text-xs font-semibold text-slate-700">
            {bot?.active
              ? bot.endsAt ? `Running until ${new Date(bot.endsAt).toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })}` : "Running until stopped"
              : "Stopped"}
          </span>
          {!bot?.active && (<>
            <select value={botDuration} onChange={(e) => setBotDuration(e.target.value)} aria-label="Bot session duration"
              className="rounded-full border border-emerald-300 bg-white px-2 py-1 text-xs font-semibold">
              <option value="30">30 minutes</option>
              <option value="60">1 hour</option>
              <option value="120">2 hours</option>
              <option value="until-stopped">Until stopped</option>
            </select>
            <button onClick={() => controlBot("start")} className="btn btn-primary btn-sm">Start bot</button>
          </>)}
          {bot?.active && <button onClick={() => controlBot("stop")} className="btn btn-sm bg-red-600 text-white">Stop bot</button>}
        </div>
      )}
      <div ref={listRef} onScroll={(e) => { const el = e.currentTarget; nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 160; }}
        className="mt-3 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200 sm:p-4">
        {hasMoreOlder && messages.length > 0 && (
          <button onClick={loadOlder} disabled={loadingOlder}
            className="self-center rounded-full bg-slate-100 px-4 py-1.5 text-xs font-semibold text-tg-blue-deep ring-1 ring-slate-200 disabled:opacity-60">
            {loadingOlder ? "Loading older messages…" : "Load older messages"}
          </button>
        )}
        {messages.length === 0 ? <p className="text-sm text-slate-500">No messages yet. Start the conversation.</p> : messages.map((m) => (
          <div key={m.id} id={`chat-msg-${m.id}`} className={`relative max-w-[85%] sm:max-w-[75%] ${m.mine ? "self-end" : "self-start"}`}
            style={{ touchAction: "pan-y", transform: swipe?.id === m.id ? `translateX(${swipe.dx}px)` : undefined, transition: swipe?.id === m.id ? "none" : "transform 150ms ease" }}
            onPointerDown={(e) => onSwipeStart(m, e)} onPointerMove={(e) => onSwipeMove(m, e)}
            onPointerUp={() => onSwipeEnd(m)} onPointerCancel={() => onSwipeEnd(m)}
            onClickCapture={(e) => { if (Date.now() - suppressClickRef.current < 400) { e.preventDefault(); e.stopPropagation(); } }}>
            {swipe?.id === m.id && swipe.dx > 8 && (
              <span aria-hidden className="absolute -left-9 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-tg-blue text-sm font-bold text-white"
                style={{ opacity: Math.min(1, swipe.dx / 56) }}>↩</span>
            )}
            <div className={`${m.mine ? "rounded-2xl rounded-br-sm bg-tg-blue px-3.5 py-2 text-white" : m.isBot ? "rounded-2xl rounded-bl-sm bg-emerald-50 px-3.5 py-2 text-slate-900 ring-1 ring-emerald-200" : "rounded-2xl rounded-bl-sm bg-slate-100 px-3.5 py-2 text-slate-900"}${highlightedId === m.id || (swipe?.id === m.id && swipe.dx >= 56) ? " ring-2 ring-amber-400" : ""}`}>
              {!m.mine && (
                <p className="flex items-center gap-1.5 text-xs font-bold text-tg-blue-deep">
                  {m.isBot && <span aria-hidden className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-[9px] font-extrabold text-white">TG</span>}
                  {m.name}
                  {m.isBot && <span className="rounded bg-emerald-600 px-1 py-px text-[9px] font-extrabold uppercase tracking-wide text-white">Bot</span>}
                </p>
              )}
              {m.replyTo && (
                <button type="button" onClick={() => jumpToOriginal(m.replyTo!.id)}
                  className={m.mine ? "mb-1 block w-full rounded-lg bg-white/15 px-2 py-1 text-left" : "mb-1 block w-full rounded-lg bg-white px-2 py-1 text-left ring-1 ring-slate-200"}>
                  {m.replyTo.deleted ? (
                    <span className={m.mine ? "text-xs italic text-white/80" : "text-xs italic text-slate-500"}>This message was deleted</span>
                  ) : (<>
                    <span className={m.mine ? "block text-[11px] font-bold text-white" : "block text-[11px] font-bold text-tg-blue-deep"}>{m.replyTo.name}{m.replyTo.isBot ? " · BOT" : ""}</span>
                    <span className="flex items-center gap-2">
                      {m.replyTo.hasImage && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={`/api/chat/${m.replyTo.id}/image`} alt="" className="h-8 w-8 shrink-0 rounded object-cover" loading="lazy" />
                      )}
                      <span className={m.mine ? "line-clamp-2 text-xs text-white/90" : "line-clamp-2 text-xs text-slate-600"}>{m.replyTo.excerpt}</span>
                    </span>
                  </>)}
                </button>
              )}
              {m.hasImage && (
                <a href={`/api/chat/${m.id}/image`} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/chat/${m.id}/image`} alt="Shared image" className="mb-1 max-h-72 w-full rounded-xl object-cover" loading="lazy" />
                </a>
              )}
              {m.body && <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>}
              <p className={m.mine ? "mt-0.5 text-right text-[11px] text-white/70" : "mt-0.5 text-[11px] text-slate-400"}>
                {new Date(m.createdAt).toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })}
              </p>
            </div>
            <div className={m.mine ? "mt-0.5 text-right" : "mt-0.5"}>
              {!banned && <button onClick={() => startReply(m)} className="text-[11px] font-semibold text-tg-blue-deep">Reply</button>}
              {(m.mine || isAdmin) && <button onClick={() => act(m.id, "delete")} className="ml-2 text-[11px] font-semibold text-red-600">Delete</button>}
              {!m.mine && <button onClick={() => act(m.id, "report")} className="ml-2 text-[11px] font-semibold text-slate-500">Report</button>}
              {isAdmin && !m.mine && !m.isBot && m.authorId && <button onClick={() => banUser(m.authorId!, m.name)} className="ml-2 text-[11px] font-semibold text-red-700">Ban</button>}
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
      {error && <p className="mt-2 shrink-0 text-sm font-semibold text-red-600">{error}</p>}
      {notice && <p className="mt-2 shrink-0 text-sm font-semibold text-emerald-700">{notice}</p>}
      {banned ? (
        <div className="mt-3 shrink-0 rounded-2xl bg-red-50 p-4 ring-1 ring-red-200">
          <p className="text-sm font-semibold text-red-700">
            You have been banned from posting in the chatroom for violating the rules.
            {banned.reason ? ` Reason: ${banned.reason}` : ""} You can still read messages.
          </p>
        </div>
      ) : (<>
      {replyTo && (
        <div className="mt-3 flex shrink-0 items-center gap-3 rounded-2xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
          {replyTo.hasImage && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/chat/${replyTo.id}/image`} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold text-tg-blue-deep">Replying to {replyTo.mine ? "yourself" : replyTo.name}</p>
            <p className="line-clamp-2 text-xs text-slate-600">{replyTo.body || "Image"}</p>
          </div>
          <button onClick={() => setReplyTo(null)} aria-label="Cancel reply" className="shrink-0 rounded-full bg-slate-200 px-2 py-0.5 text-sm font-bold text-slate-600">×</button>
        </div>
      )}
      {imagePreview && (
        <div className="mt-3 flex shrink-0 items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imagePreview} alt="Image to send" className="h-16 w-16 rounded-xl object-cover ring-1 ring-slate-200" />
          <button onClick={clearImage} className="text-xs font-semibold text-red-600">Remove image</button>
        </div>
      )}
      <div className="mt-3 flex shrink-0 gap-2">
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
          onChange={(e) => pickImage(e.target.files?.[0] ?? null)} />
        <button onClick={() => fileRef.current?.click()} disabled={sending} aria-label="Attach image"
          className="rounded-full bg-slate-100 px-3 py-2.5 text-sm font-semibold text-tg-blue-deep ring-1 ring-slate-200 disabled:opacity-60">Image</button>
        <input ref={inputRef} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") send(); }}
          maxLength={500} placeholder={replyTo ? "Write your reply…" : imageFile ? "Add a caption (optional)…" : "Write a message…"} className="min-w-0 flex-1 rounded-full border border-slate-300 bg-white px-4 py-2.5 text-sm" />
        <button onClick={send} disabled={sending || waitSeconds > 0 || (!draft.trim() && !imageFile)} className="btn btn-primary btn-sm">{sending ? "Sending…" : waitSeconds > 0 ? `Wait ${waitSeconds}s` : "Send"}</button>
      </div>
      </>)}
    </div>
  );
}
