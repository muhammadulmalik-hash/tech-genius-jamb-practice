"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { CHAT_ADMIN_MAX_LENGTH, CHAT_ANNOUNCEMENT_MAX_LENGTH, CHAT_MAX_LENGTH, mergeChatMessages, type ChatMessageView } from "@/lib/chat";
import { linkifyChatText } from "@/lib/chatRooms";
import type { ChatPinnedView } from "@/lib/chatPin";

type Message = ChatMessageView;

type RoomSummary = {
  id: string; name: string; description: string; joinRule: string;
  active: boolean; kind?: string; myRole: string; memberCount: number; unread: number;
  joinCode?: string;
};
type RoomMember = { userId: string; name: string; role: string; mine: boolean };
type Person = {
  userId: string; name: string; course: string | null;
  hasPicture: boolean; pictureUpdatedAt: string | null;
};
type InboxChat = Person & { roomId: string | null; preview: string; lastAt: string; unread: number };
type InboxData = {
  incoming: (Person & { requestedAt: string })[];
  outgoing: (Person & { requestedAt: string })[];
  chats: InboxChat[];
  people: (Person & { status: string })[];
  blocked: Person[];
  unread: number;
};
type Section = "public" | "private" | "inbox";

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";
}
function Avatar({ person, size = 40 }: { person: Person; size?: number }) {
  return person.hasPicture ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/api/chat/people/${person.userId}/picture?v=${encodeURIComponent(person.pictureUpdatedAt ?? "")}`}
      alt="" width={size} height={size}
      className="shrink-0 rounded-full object-cover ring-1 ring-slate-200"
      style={{ width: size, height: size }} loading="lazy" />
  ) : (
    <span aria-hidden className="flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-tg-blue to-emerald-500 font-extrabold text-white"
      style={{ width: size, height: size, fontSize: Math.max(11, size * 0.36) }}>
      {initials(person.name)}
    </span>
  );
}
function dayLabel(iso: string) {
  const d = new Date(iso); const today = new Date();
  const same = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (same(d, today)) return "Today";
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
  if (same(d, yesterday)) return "Yesterday";
  return d.toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });
}
function listTime(iso: string) {
  const d = new Date(iso);
  return dayLabel(iso) === "Today"
    ? d.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })
    : dayLabel(iso);
}

function formatVoiceTime(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Voice-note bubble player: play/pause, progress, duration,
 * decorative waveform bars. */
function VoiceNotePlayer({ messageId, duration, mine }: {
  messageId: string; duration: number; mine: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [total, setTotal] = useState(duration);
  const bars = Array.from({ length: 24 }, (_, i) =>
    6 + ((messageId.charCodeAt(i % messageId.length) * (i + 3)) % 16));
  const shownTotal = total > 0 && Number.isFinite(total) ? total : duration;
  const progress = shownTotal > 0 ? Math.min(1, elapsed / shownTotal) : 0;
  return (
    <div className="mb-1 flex min-w-[220px] items-center gap-2">
      <audio ref={audioRef} src={`/api/chat/${messageId}/voice`} preload="metadata"
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setElapsed(0); }}
        onTimeUpdate={(e) => setElapsed(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => { if (Number.isFinite(e.currentTarget.duration)) setTotal(e.currentTarget.duration); }} />
      <button type="button" aria-label={playing ? "Pause voice note" : "Play voice note"}
        onClick={() => { const a = audioRef.current; if (!a) return; if (a.paused) void a.play().catch(() => {}); else a.pause(); }}
        className={mine
          ? "flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-sm font-extrabold text-tg-blue-deep"
          : "flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-tg-blue text-sm font-extrabold text-white"}>
        {playing ? "❚❚" : "▶"}
      </button>
      <span className="min-w-0 flex-1">
        <span className="flex h-6 items-end gap-[2px]" aria-hidden>
          {bars.map((h, i) => (
            <span key={i} style={{ height: `${h}px` }}
              className={`w-[3px] rounded ${i / bars.length <= progress
                ? (mine ? "bg-white" : "bg-tg-blue")
                : (mine ? "bg-white/40" : "bg-slate-300")}`} />
          ))}
        </span>
        <span className={mine ? "block text-[11px] text-white/80" : "block text-[11px] text-slate-500"}>
          🎙 Voice note · {formatVoiceTime(playing || elapsed > 0 ? elapsed : shownTotal)}
          {elapsed > 0 ? ` / ${formatVoiceTime(shownTotal)}` : ""}
        </span>
      </span>
    </div>
  );
}

export default function ChatRoom({ initialRoomId = null, initialSection = null }: {
  initialRoomId?: string | null;
  initialSection?: Section | null;
} = {}) {
  // Public opens by default; Private and Inbox are the other
  // sections. Private rooms join by room CODE only — no
  // invite link. Push taps land inside the room/DM itself.
  const [section, setSection] = useState<Section>(
    initialSection ?? (initialRoomId ? "private" : "public"));
  const [activeRoomId, setActiveRoomId] = useState<string | null>(initialRoomId);
  const activeRoomRef = useRef<string | null>(initialRoomId);
  const sectionRef = useRef(section);
  sectionRef.current = section;
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [pendingRequests, setPendingRequests] = useState<{ roomId: string; roomName: string }[]>([]);
  const [roomInfo, setRoomInfo] = useState<RoomSummary | null>(null);
  const [roomMembers, setRoomMembers] = useState<RoomMember[]>([]);
  const [roomRequests, setRoomRequests] = useState<{ userId: string; name: string }[]>([]);
  const [showRoomSettings, setShowRoomSettings] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createDescription, setCreateDescription] = useState("");
  const [createRule, setCreateRule] = useState<"free" | "request">("free");
  const [joinCode, setJoinCode] = useState("");
  const [roomBusy, setRoomBusy] = useState(false);
  const [attachFile, setAttachFile] = useState<File | null>(null);
  // Voice note recording: tap mic to start, tap stop to
  // preview, then send or discard. Max 10 minutes.
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [voiceFile, setVoiceFile] = useState<File | null>(null);
  const [voiceDuration, setVoiceDuration] = useState(0);
  const [voicePreview, setVoicePreview] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordStartedRef = useRef(0);
  const recordCancelledRef = useRef(false);
  const attachRef = useRef<HTMLInputElement>(null);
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
  // One pinned message per scope (public/room/DM) + whether
  // this student may pin/unpin here (server-decided).
  const [pinned, setPinned] = useState<ChatPinnedView | null>(null);
  const [canPin, setCanPin] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);
  // Long-press / right-click / hover-button action popup.
  const [menuMessage, setMenuMessage] = useState<Message | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const swipeStartRef = useRef<{ id: string; x: number; y: number } | null>(null);
  const suppressClickRef = useRef(0);
  const replyToRef = useRef<Message | null>(null);
  replyToRef.current = replyTo;
  const [announcementDraft, setAnnouncementDraft] = useState("");
  // Tech Genius Bot welcome On/Off (admin controls only).
  const [bot, setBot] = useState<{ welcomeEnabled: boolean } | null>(null);
  // Inbox: friend requests, friend chats, find people.
  const [inbox, setInbox] = useState<InboxData | null>(null);
  const [peopleQuery, setPeopleQuery] = useState("");
  const [showPeople, setShowPeople] = useState(false);
  const [inboxBusy, setInboxBusy] = useState(false);
  const [dmFriend, setDmFriend] = useState<Person | null>(null);
  const [dmTyping, setDmTyping] = useState(false);
  const [tabUnread, setTabUnread] = useState({ public: 0, private: 0, inbox: 0 });
  const lastTypingRef = useRef(0);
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
  // View generation: bumped on every Public<->Private or
  // room-to-room switch. A poll response captured under an
  // older generation is discarded, so a slow public poll
  // can never sync public messages into a private room
  // (2026-12-15 leak), nor private into public.
  const viewGenRef = useRef(0);
  const currentScope = () =>
    sectionRef.current === "public"
      ? "public"
      : activeRoomRef.current
        ? `room:${activeRoomRef.current}`
        : `${sectionRef.current}-list`;

  useEffect(() => {
    if (waitSeconds <= 0) return;
    const t = setTimeout(() => setWaitSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [waitSeconds]);

  const load = useCallback(async () => {
    const roomId = sectionRef.current === "public" ? null : activeRoomRef.current;
    if (sectionRef.current !== "public" && !roomId) return;
    const scope = roomId ? `room:${roomId}` : "public";
    const gen = viewGenRef.current;
    try {
      const res = await fetch(roomId ? `/api/chat?room=${encodeURIComponent(roomId)}` : "/api/chat", { cache: "no-store" });
      const data = await res.json();
      // Student switched view while this poll was in flight:
      // discard it whole — applying it would sync the old
      // view's messages into the newly opened one.
      if (gen !== viewGenRef.current || scope !== currentScope()) return;
      if (res.ok) {
        // Merge, never replace: older history already loaded
        // stays, new messages arrive, recent deletions vanish.
        // Scope-filtered: only this view's messages may merge.
        setMessages((prev) => mergeChatMessages(prev, data.messages, data.deletedIds ?? [], roomId ?? null));
        // If the message being replied to was deleted, drop
        // the reply selection instead of quoting removed text.
        if (replyToRef.current && (data.deletedIds ?? []).includes(replyToRef.current.id)) setReplyTo(null);
        setIsAdmin(Boolean(data.isAdmin));
        if (data.room) setRoomInfo(data.room);
        if (data.dm) { setDmFriend(data.dm.friend); setDmTyping(Boolean(data.dm.typing)); }
        if (roomId) window.dispatchEvent(new Event("tg-chat-read"));
        if (data.bot) setBot(data.bot);
        setBanned(data.banned ?? null);
        if ("pinned" in data) { setPinned(data.pinned ?? null); setCanPin(Boolean(data.canPin)); }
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
    const gen = viewGenRef.current;
    try {
      const roomId = sectionRef.current === "public" ? null : activeRoomRef.current;
      const scope = roomId ? `room:${roomId}` : "public";
      const res = await fetch(`/api/chat?before=${encodeURIComponent(oldest.id)}${roomId ? `&room=${encodeURIComponent(roomId)}` : ""}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (gen !== viewGenRef.current || scope !== currentScope()) { setLoadingOlder(false); return; }
      if (!res.ok) {
        setError(data.error ?? "Could not load older messages. Try again.");
      } else {
        loadedOlderRef.current = true;
        setMessages((prev) => mergeChatMessages(prev, data.messages, data.deletedIds ?? [], roomId ?? null));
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
    if (!loadedOnce || document.hidden || section !== "public") return;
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
  }, [messages, announcementUpdatedAt, loadedOnce, section]);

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
    if (banned || lockedMember) return;
    setReplyTo(m); setError("");
    inputRef.current?.focus();
  }
  // Slide a message right to reply (WhatsApp-style). Touch/pen
  // only; mouse and keyboard users get the Reply button.
  // touch-action pan-y keeps vertical scrolling working.
  function clearLongPress() {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = null;
  }
  function openMessageMenu(m: Message) {
    clearLongPress();
    swipeStartRef.current = null; setSwipe(null);
    suppressClickRef.current = Date.now();
    navigator.vibrate?.(10);
    setMenuMessage(m);
  }
  function onSwipeStart(m: Message, e: React.PointerEvent) {
    swipeStartRef.current = { id: m.id, x: e.clientX, y: e.clientY };
    // Hold ~550ms opens the action popup (Reply/Pin/Delete/
    // Report/Ban, permission-aware). Moving, scrolling or
    // swiping cancels it, so swipe-to-reply and scrolling
    // are unchanged; a normal tap (e.g. image) still works.
    clearLongPress();
    longPressTimerRef.current = setTimeout(() => openMessageMenu(m), 550);
  }
  function onSwipeMove(m: Message, e: React.PointerEvent) {
    const start = swipeStartRef.current;
    if (!start || start.id !== m.id) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) clearLongPress();
    if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 12) { swipeStartRef.current = null; setSwipe(null); return; }
    if (!banned && !lockedMember && dx > 4) setSwipe({ id: m.id, dx: Math.min(dx, 84) });
  }
  function onSwipeEnd(m: Message) {
    clearLongPress();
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
    const gen = viewGenRef.current;
    for (let i = 0; i < 10 && more && current.length > 0; i++) {
      try {
        const roomId = sectionRef.current === "public" ? null : activeRoomRef.current;
        const scope = roomId ? `room:${roomId}` : "public";
        const res = await fetch(`/api/chat?before=${encodeURIComponent(current[0].id)}${roomId ? `&room=${encodeURIComponent(roomId)}` : ""}`, { cache: "no-store" });
        const data = await res.json().catch(() => ({}));
        if (gen !== viewGenRef.current || scope !== currentScope()) return;
        if (!res.ok) break;
        loadedOlderRef.current = true;
        current = mergeChatMessages(current, data.messages, data.deletedIds ?? [], roomId ?? null);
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


  const inPrivateRoom = section === "private" && Boolean(activeRoomId);
  const inDm = section === "inbox" && Boolean(activeRoomId);
  const inRoom = inPrivateRoom || inDm;
  const roomAdmin = roomInfo?.myRole === "owner" || roomInfo?.myRole === "admin";
  const roomLocked = inPrivateRoom && roomInfo?.kind !== "dm" && roomInfo?.active === false;
  const lockedMember = roomLocked && !roomAdmin;

  function resetChatView() {
    viewGenRef.current += 1;
    setMessages([]); setLoadedOnce(false); setHasMoreOlder(false);
    loadedOlderRef.current = false; newestIdRef.current = null;
    setReplyTo(null); setAnnouncement(null); setAnnouncementUpdatedAt(null);
    setPinned(null); setCanPin(false); setMenuMessage(null); clearLongPress();
    setDmTyping(false);
    setError(""); setNotice(""); clearImage(); setAttachFile(null); clearVoice(); if (recording) cancelRecording();
  }
  async function loadRooms() {
    try {
      const res = await fetch("/api/chat/rooms", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (currentScope() !== "private-list") return;
      if (res.ok) { setRooms(data.rooms ?? []); setPendingRequests(data.pendingRequests ?? []); }
    } catch { /* next visit retries */ }
  }
  async function loadRoomDetail(roomId: string) {
    try {
      const res = await fetch(`/api/chat/rooms/${encodeURIComponent(roomId)}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      // Switched room/section meanwhile: never paint another
      // room's info, members or requests into this view.
      if (sectionRef.current !== "private" || activeRoomRef.current !== roomId) return;
      if (res.ok) {
        setRoomInfo(data.room); setRoomMembers(data.members ?? []);
        setRoomRequests(data.requests ?? []);
      } else if (res.status === 403) {
        setError(data.error ?? "You are not a member of this room.");
        backToRooms();
      }
    } catch { /* poll retries */ }
  }
  function openRoom(roomId: string, target: Section = "private") {
    resetChatView();
    activeRoomRef.current = roomId; setActiveRoomId(roomId);
    setSection(target); sectionRef.current = target;
    setShowRoomSettings(false);
    if (target === "private") void loadRoomDetail(roomId);
    setTimeout(() => void load(), 0);
  }
  function backToRooms() {
    resetChatView();
    activeRoomRef.current = null; setActiveRoomId(null);
    setRoomInfo(null); setRoomMembers([]); setRoomRequests([]);
    setSection("private"); sectionRef.current = "private";
    void loadRooms();
  }
  function switchSection(next: Section) {
    if (next === section) return;
    resetChatView();
    activeRoomRef.current = null; setActiveRoomId(null); setRoomInfo(null); setDmFriend(null);
    setSection(next); sectionRef.current = next;
    if (next === "private") void loadRooms();
    else if (next === "inbox") void loadInbox();
    else setTimeout(() => void load(), 0);
  }
  async function loadInbox(query = peopleQuery) {
    try {
      const res = await fetch(`/api/chat/inbox${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ""}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (sectionRef.current !== "inbox") return;
      if (res.ok) setInbox(data);
    } catch { /* next poll retries */ }
  }
  async function inboxAction(action: string, userId: string, confirmText?: string) {
    if (inboxBusy) return;
    if (confirmText && !window.confirm(confirmText)) return;
    setInboxBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/chat/inbox", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, userId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? "Something went wrong.");
      else if ((action === "accept" || action === "open") && data.roomId) {
        if (data.friend) setDmFriend(data.friend);
        openRoom(data.roomId, "inbox");
      } else {
        setNotice(
          action === "request" ? "Friend request sent."
          : action === "decline" ? "Request declined."
          : action === "cancel" ? "Request cancelled."
          : action === "unfriend" ? "Removed from your friends."
          : action === "block" ? "Student blocked. They cannot request or message you."
          : action === "unblock" ? "Student unblocked."
          : "Done.");
        if ((action === "unfriend" || action === "block") && inDm) {
          resetChatView();
          activeRoomRef.current = null; setActiveRoomId(null); setDmFriend(null);
        }
        await loadInbox();
      }
    } catch { setError("Something went wrong. Check your connection."); }
    setInboxBusy(false);
  }
  function backToInbox() {
    resetChatView();
    activeRoomRef.current = null; setActiveRoomId(null); setDmFriend(null);
    setSection("inbox"); sectionRef.current = "inbox";
    void loadInbox();
  }
  // Tab unread badges + inbox refresh.
  useEffect(() => {
    const poll = async () => {
      try {
        const res = await fetch("/api/chat/unread", { cache: "no-store" });
        const data = await res.json().catch(() => ({}));
        if (res.ok) setTabUnread({ public: data.public ?? 0, private: data.private ?? 0, inbox: data.inbox ?? 0 });
      } catch { /* header badge retries */ }
      if (sectionRef.current === "inbox" && !activeRoomRef.current) void loadInbox();
    };
    void poll();
    const t = setInterval(() => { if (!document.hidden) void poll(); }, 10000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (section === "private" && !activeRoomId) void loadRooms();
    if (section === "inbox" && !activeRoomId) void loadInbox();
    if (section === "private" && activeRoomId) void loadRoomDetail(activeRoomId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Keep room members/requests fresh while inside a room.
  useEffect(() => {
    if (!inPrivateRoom || !activeRoomId) return;
    const t = setInterval(() => { if (!document.hidden) void loadRoomDetail(activeRoomId); }, 10000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inPrivateRoom, activeRoomId]);

  async function createRoom() {
    if (roomBusy || !createName.trim()) return;
    setRoomBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/chat/rooms", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: createName, description: createDescription, joinRule: createRule }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? "Could not create the room.");
      else {
        setCreateName(""); setCreateDescription("");
        setNotice(`Room created. Share the room code ${data.room.joinCode} with students you want to join.`);
        openRoom(data.room.id);
      }
    } catch { setError("Could not create the room. Check your connection."); }
    setRoomBusy(false);
  }
  async function joinRoom() {
    if (roomBusy || !joinCode.trim()) return;
    setRoomBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/chat/rooms/join", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: joinCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? "Could not join that room.");
      else if (data.status === "pending") {
        setNotice(`Request sent to ${data.roomName}. A room admin must accept it before you can enter.`);
        setJoinCode(""); void loadRooms();
      } else {
        setJoinCode("");
        setNotice(`You joined ${data.roomName}.`);
        openRoom(data.roomId);
      }
    } catch { setError("Could not join that room. Check your connection."); }
    setRoomBusy(false);
  }
  async function roomAction(action: string, userId?: string, confirmText?: string) {
    if (!activeRoomId || roomBusy) return;
    if (confirmText && !window.confirm(confirmText)) return;
    setRoomBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch(`/api/chat/rooms/${encodeURIComponent(activeRoomId)}/actions`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...(userId ? { userId } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? "Something went wrong.");
      else if (action === "leave") { setNotice("You left the room."); backToRooms(); }
      else { setNotice("Done."); await loadRoomDetail(activeRoomId); }
    } catch { setError("Something went wrong. Check your connection."); }
    setRoomBusy(false);
  }
  async function patchRoom(patch: Record<string, unknown>, doneNotice: string) {
    if (!activeRoomId || roomBusy) return;
    setRoomBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch(`/api/chat/rooms/${encodeURIComponent(activeRoomId)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? "Could not update the room.");
      else { setRoomInfo(data.room); setNotice(doneNotice); await load(); }
    } catch { setError("Could not update the room. Check your connection."); }
    setRoomBusy(false);
  }
  async function deleteRoom() {
    if (!activeRoomId || roomBusy) return;
    if (!window.confirm("Delete this group permanently? All members and messages will be removed. This cannot be undone.")) return;
    setRoomBusy(true); setError("");
    try {
      const res = await fetch(`/api/chat/rooms/${encodeURIComponent(activeRoomId)}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? "Could not delete the room.");
      else { setNotice("Room deleted."); backToRooms(); }
    } catch { setError("Could not delete the room. Check your connection."); }
    setRoomBusy(false);
  }
  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setNotice("Room code copied. Share the code with students you want in this room.");
    } catch { setNotice(`Room code: ${code}`); }
  }
  function pickAttach(file: File | null) {
    setError("");
    if (!file) return;
    if (/\.apk$/i.test(file.name)) { setError("APK files are not allowed here."); return; }
    if (file.size > 10 * 1024 * 1024) { setError("File is too large — choose one under 10 MB."); return; }
    // Pictures still show inline; everything else is a
    // downloadable file attachment.
    if (["image/jpeg", "image/png", "image/webp"].includes(file.type)) { void pickImage(file); return; }
    clearImage();
    setAttachFile(file);
  }

  function clearVoice() {
    if (voicePreview) URL.revokeObjectURL(voicePreview);
    setVoiceFile(null); setVoiceDuration(0); setVoicePreview(null);
  }
  function stopRecordStream() {
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    recordTimerRef.current = null;
    recordStreamRef.current?.getTracks().forEach((track) => track.stop());
    recordStreamRef.current = null;
    setRecording(false);
  }
  async function startRecording() {
    setError(""); setNotice("");
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("Voice notes are not supported on this browser. Try Chrome on your phone.");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError("Microphone permission was denied. Allow microphone access for this site in your browser settings, then try again.");
      return;
    }
    clearImage(); setAttachFile(null); clearVoice();
    recordStreamRef.current = stream;
    recordChunksRef.current = [];
    recordCancelledRef.current = false;
    const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]
      .find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 48000 });
    recorderRef.current = recorder;
    recorder.ondataavailable = (e) => { if (e.data.size > 0) recordChunksRef.current.push(e.data); };
    recorder.onstop = () => {
      const seconds = Math.max(1, Math.round((Date.now() - recordStartedRef.current) / 1000));
      stopRecordStream();
      if (recordCancelledRef.current) { recordChunksRef.current = []; return; }
      const type = (recorder.mimeType || "audio/webm").split(";")[0];
      const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
      const file = new File(recordChunksRef.current, `voice-note.${ext}`, { type });
      recordChunksRef.current = [];
      if (file.size === 0) { setError("That recording was empty. Record again."); return; }
      if (file.size > 25 * 1024 * 1024) { setError("Voice note is too large — keep it under 25 MB."); return; }
      setVoiceFile(file);
      setVoiceDuration(Math.min(600, seconds));
      setVoicePreview(URL.createObjectURL(file));
    };
    recordStartedRef.current = Date.now();
    setRecordSeconds(0);
    setRecording(true);
    recorder.start();
    recordTimerRef.current = setInterval(() => {
      const seconds = Math.floor((Date.now() - recordStartedRef.current) / 1000);
      setRecordSeconds(seconds);
      if (seconds >= 600) recorderRef.current?.stop();
    }, 500);
  }
  function stopRecording() { recorderRef.current?.stop(); }
  function cancelRecording() {
    recordCancelledRef.current = true;
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    else stopRecordStream();
  }

  async function send() {
    const body = draft.trim();
    if ((!body && !imageFile && !attachFile && !voiceFile) || sending) return;
    // No message countdown in private rooms; public keeps 10s.
    if (!inRoom && waitSeconds > 0) return;
    setSending(true); setError(""); setNotice("");
    try {
      const endpoint = inRoom && activeRoomId
        ? `/api/chat?room=${encodeURIComponent(activeRoomId)}` : "/api/chat";
      const res = imageFile || attachFile || voiceFile
        ? await fetch(endpoint, { method: "POST", body: (() => { const f = new FormData(); f.set("body", body); if (imageFile) f.set("image", imageFile); if (attachFile) f.set("file", attachFile); if (voiceFile) { f.set("voice", voiceFile); f.set("voiceDuration", String(voiceDuration)); } if (replyTo) f.set("replyToId", replyTo.id); return f; })() })
        : await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body, ...(replyTo ? { replyToId: replyTo.id } : {}) }) });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not send. Try again.");
        if (typeof data.retryAfterSeconds === "number") setWaitSeconds(data.retryAfterSeconds);
      } else { setDraft(""); clearImage(); setAttachFile(null); clearVoice(); setReplyTo(null); if (!inRoom) setWaitSeconds(10); await load(); }
    } catch { setError("Could not send. Check your connection."); }
    setSending(false);
  }

  async function controlBot(action: "on" | "off") {
    setError(""); setNotice("");
    const res = await fetch("/api/chat/bot", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setError(data.error ?? "Could not control the bot.");
    else {
      setBot(data.bot);
      setNotice(action === "on"
        ? "Tech Genius Bot is on — it will welcome first-time chatroom messengers."
        : "Tech Genius Bot is off — no welcomes will be posted.");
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
    else {
      if (kind === "delete" && pinned?.id === id) setPinned(null);
      setNotice(kind === "delete" ? "Message deleted." : "Reported. An admin will review it.");
      await load();
    }
  }

  async function togglePin(m: Message) {
    if (pinBusy) return;
    setMenuMessage(null);
    setPinBusy(true); setError(""); setNotice("");
    const roomId = sectionRef.current === "public" ? null : activeRoomRef.current;
    try {
      const res = pinned?.id === m.id
        ? await fetch(`/api/chat/pin${roomId ? `?room=${encodeURIComponent(roomId)}` : ""}`, { method: "DELETE" })
        : await fetch("/api/chat/pin", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ messageId: m.id, roomId }),
          });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? "Could not update the pinned message.");
      else {
        setPinned(data.pinned ?? null);
        setNotice(pinned?.id === m.id
          ? "Message unpinned."
          : data.replaced
            ? "Message pinned. It replaced the previous pinned message."
            : "Message pinned at the top of this chat.");
        await load();
      }
    } catch { setError("Could not update the pinned message. Check your connection."); }
    setPinBusy(false);
  }
  async function unpinCurrent() {
    if (!pinned || pinBusy) return;
    const target = messages.find((m) => m.id === pinned.id)
      ?? ({ id: pinned.id } as Message);
    await togglePin(target);
  }
  useEffect(() => {
    if (!menuMessage) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuMessage(null); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuMessage]);

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      <div className="shrink-0">
        <h1 className="text-2xl font-extrabold tracking-tight text-tg-blue-deep">Student chatroom</h1>
        <p className="mt-0.5 text-sm text-slate-600">Talk with other Tech Genius students. Be kind — no links, no phone numbers, no spam in Public.</p>
      </div>

      <div className="mt-3 grid shrink-0 grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1 ring-1 ring-slate-200" role="tablist" aria-label="Chatroom sections">
        {([["public", "Public"], ["private", "Private"], ["inbox", "Inbox"]] as [Section, string][]).map(([key, label]) => (
          <button key={key} onClick={() => switchSection(key)} role="tab" aria-selected={section === key}
            className={`relative flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-sm font-extrabold transition ${section === key ? "bg-white text-tg-blue-deep shadow-sm ring-1 ring-slate-200" : "text-slate-500"}`}>
            {label}
            {tabUnread[key] > 0 && section !== key && (
              <span className="rounded-full bg-red-600 px-1.5 py-px text-[10px] font-extrabold text-white">{tabUnread[key] > 99 ? "99+" : tabUnread[key]}</span>
            )}
          </button>
        ))}
      </div>
      {section === "inbox" && !activeRoomId && (
        <div className="mt-3 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pb-2">
          {error && <p className="text-sm font-semibold text-red-600">{error}</p>}
          {notice && <p className="text-sm font-semibold text-emerald-700">{notice}</p>}
          {!inbox ? (
            <div className="rounded-2xl bg-white p-6 text-center shadow-sm ring-1 ring-slate-200">
              <p className="text-sm font-semibold text-slate-500">Loading your inbox…</p>
            </div>
          ) : (<>
          {(inbox.incoming.length > 0 || inbox.outgoing.length > 0) && (
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <h2 className="text-sm font-extrabold text-tg-blue-deep">Friend requests</h2>
              {inbox.incoming.map((person) => (
                <div key={person.userId} className="mt-3 flex items-center gap-3">
                  <Avatar person={person} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-slate-900">{person.name}</span>
                    <span className="block truncate text-[11px] text-slate-500">{person.course ?? "Tech Genius student"} · wants to be friends</span>
                  </span>
                  <button disabled={inboxBusy} onClick={() => inboxAction("accept", person.userId)} className="btn btn-primary btn-sm">Accept</button>
                  <button disabled={inboxBusy} onClick={() => inboxAction("decline", person.userId)} className="btn btn-sm bg-slate-100 text-red-600 ring-1 ring-slate-200">Decline</button>
                </div>
              ))}
              {inbox.outgoing.map((person) => (
                <div key={person.userId} className="mt-3 flex items-center gap-3">
                  <Avatar person={person} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-slate-900">{person.name}</span>
                    <span className="block truncate text-[11px] text-slate-500">Request pending</span>
                  </span>
                  <button disabled={inboxBusy} onClick={() => inboxAction("cancel", person.userId)} className="btn btn-sm bg-slate-100 text-slate-600 ring-1 ring-slate-200">Cancel</button>
                </div>
              ))}
            </div>
          )}
          <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
            <div className="flex items-center gap-2">
              <h2 className="flex-1 text-sm font-extrabold text-tg-blue-deep">Chats with friends</h2>
              <button onClick={() => setShowPeople((v) => !v)} className="btn btn-primary btn-sm">
                {showPeople ? "Close" : "Find people"}
              </button>
            </div>
            {inbox.chats.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">No chats yet. Tap Find people, send a friend request, and chat once they accept.</p>
            ) : inbox.chats.map((chat) => (
              <button key={chat.userId} disabled={inboxBusy}
                onClick={() => { setDmFriend(chat); void inboxAction("open", chat.userId); }}
                className="mt-2 flex w-full items-center gap-3 rounded-2xl px-2 py-2.5 text-left transition hover:bg-slate-50">
                <Avatar person={chat} size={46} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm font-bold text-slate-900">{chat.name}</span>
                    <span className="shrink-0 text-[11px] font-semibold text-slate-400">{listTime(chat.lastAt)}</span>
                  </span>
                  <span className={`block truncate text-xs ${chat.unread > 0 ? "font-bold text-slate-800" : "text-slate-500"}`}>{chat.preview}</span>
                </span>
                {chat.unread > 0 && (
                  <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-extrabold text-white">{chat.unread > 99 ? "99+" : chat.unread}</span>
                )}
              </button>
            ))}
          </div>
          {showPeople && (
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <h2 className="text-sm font-extrabold text-tg-blue-deep">Find people</h2>
              <p className="mt-0.5 text-[11px] text-slate-500">Students on Tech Genius. Emails and phone numbers are never shown.</p>
              <input value={peopleQuery}
                onChange={(e) => { setPeopleQuery(e.target.value); void loadInbox(e.target.value); }}
                placeholder="Search by name or course…" maxLength={60}
                className="mt-2 w-full rounded-full border border-slate-300 px-4 py-2.5 text-sm" />
              {inbox.people.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">No students found. Try another name or course.</p>
              ) : inbox.people.map((person) => (
                <div key={person.userId} className="mt-3 flex items-center gap-3">
                  <Avatar person={person} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-slate-900">{person.name}</span>
                    <span className="block truncate text-[11px] text-slate-500">{person.course ?? "Tech Genius student"}</span>
                  </span>
                  {person.status === "friends" ? (
                    <button disabled={inboxBusy} onClick={() => { setDmFriend(person); void inboxAction("open", person.userId); }} className="btn btn-primary btn-sm">Message</button>
                  ) : person.status === "pending-outgoing" ? (
                    <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-500">Pending</span>
                  ) : person.status === "pending-incoming" ? (
                    <button disabled={inboxBusy} onClick={() => inboxAction("accept", person.userId)} className="btn btn-primary btn-sm">Accept</button>
                  ) : (
                    <button disabled={inboxBusy} onClick={() => inboxAction("request", person.userId)} className="btn btn-primary btn-sm">Add friend</button>
                  )}
                </div>
              ))}
            </div>
          )}
          {inbox.blocked.length > 0 && (
            <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
              <h2 className="text-sm font-extrabold text-tg-blue-deep">Blocked students</h2>
              {inbox.blocked.map((person) => (
                <div key={person.userId} className="mt-3 flex items-center gap-3">
                  <Avatar person={person} />
                  <span className="min-w-0 flex-1 truncate text-sm font-bold text-slate-900">{person.name}</span>
                  <button disabled={inboxBusy} onClick={() => inboxAction("unblock", person.userId)} className="btn btn-sm bg-slate-100 text-tg-blue-deep ring-1 ring-slate-200">Unblock</button>
                </div>
              ))}
            </div>
          )}
          </>)}
        </div>
      )}
      {section === "private" && !activeRoomId && (
        <div className="mt-3 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
          <p className="text-sm text-slate-600">Private rooms are joined by room code only. Create your own room, or enter a code to join one.</p>
          {error && <p className="text-sm font-semibold text-red-600">{error}</p>}
          {notice && <p className="text-sm font-semibold text-emerald-700">{notice}</p>}
          <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-sm font-extrabold text-tg-blue-deep">Create a private room</h2>
            <input value={createName} onChange={(e) => setCreateName(e.target.value)} maxLength={60}
              placeholder="Room name, e.g. Physics revision group" className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            <input value={createDescription} onChange={(e) => setCreateDescription(e.target.value)} maxLength={200}
              placeholder="Short description (optional)" className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            <div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold">
              <button onClick={() => setCreateRule("free")}
                className={createRule === "free" ? "btn btn-primary btn-sm" : "btn btn-sm bg-slate-100 text-tg-blue-deep ring-1 ring-slate-200"}>Anyone with code joins freely</button>
              <button onClick={() => setCreateRule("request")}
                className={createRule === "request" ? "btn btn-primary btn-sm" : "btn btn-sm bg-slate-100 text-tg-blue-deep ring-1 ring-slate-200"}>I accept join requests</button>
            </div>
            <button onClick={createRoom} disabled={roomBusy || !createName.trim()} className="btn btn-primary btn-sm mt-3">Create room</button>
            <p className="mt-2 text-[11px] text-slate-500">You are the room admin. You can create up to 3 rooms and be in up to 10.</p>
          </div>
          <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-sm font-extrabold text-tg-blue-deep">Join with a code</h2>
            <div className="mt-2 flex gap-2">
              <input value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase())} maxLength={12}
                placeholder="Room code" className="min-w-0 flex-1 rounded-full border border-slate-300 px-4 py-2 text-sm uppercase" />
              <button onClick={joinRoom} disabled={roomBusy || !joinCode.trim()} className="btn btn-primary btn-sm">Join room</button>
            </div>
          </div>
          {pendingRequests.length > 0 && (
            <div className="rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
              <h2 className="text-sm font-extrabold text-amber-800">Waiting for acceptance</h2>
              {pendingRequests.map((r) => (
                <p key={r.roomId} className="mt-1 text-sm text-slate-700">{r.roomName} — a room admin must accept your request.</p>
              ))}
            </div>
          )}
          <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
            <h2 className="text-sm font-extrabold text-tg-blue-deep">Your private rooms</h2>
            {rooms.length === 0
              ? <p className="mt-2 text-sm text-slate-500">No private rooms yet. Create one above, or join with a code.</p>
              : rooms.map((r) => (
                <button key={r.id} onClick={() => openRoom(r.id)}
                  className="mt-2 flex w-full items-center gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-left ring-1 ring-slate-200">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-slate-900">{r.name}</span>
                    <span className="block text-[11px] text-slate-500">
                      {r.memberCount} member{r.memberCount === 1 ? "" : "s"} · {r.myRole}{r.active ? "" : " · locked"}
                    </span>
                  </span>
                  {r.unread > 0 && (
                    <span className="rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-extrabold text-white">{r.unread > 99 ? "99+" : r.unread}</span>
                  )}
                </button>
              ))}
          </div>
        </div>
      )}
      {inPrivateRoom && roomInfo && (
        <div className="mt-3 shrink-0 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={backToRooms} className="text-xs font-bold text-tg-blue-deep">← Rooms</button>
            <span className="min-w-0 flex-1 truncate text-sm font-extrabold text-slate-900">{roomInfo.name}</span>
            <span className="text-[11px] font-semibold text-slate-500">{roomInfo.memberCount} members · {roomInfo.myRole}</span>
            <button onClick={() => setShowRoomSettings((v) => !v)} className="btn btn-sm bg-slate-100 text-tg-blue-deep ring-1 ring-slate-200">
              {showRoomSettings ? "Close settings" : "Room settings"}
            </button>
          </div>
          {roomInfo.description && <p className="mt-1 text-xs text-slate-600">{roomInfo.description}</p>}
          {roomLocked && (
            <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
              This group is locked. Only admins can send messages. Members can read, and people can still join or request to join.
            </p>
          )}
          {showRoomSettings && (
            <div className="mt-3 border-t border-slate-100 pt-3">
              {roomAdmin && roomInfo.joinCode && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold text-slate-700">Join code: {roomInfo.joinCode}</span>
                  <button onClick={() => copyCode(roomInfo.joinCode!)} className="btn btn-sm bg-slate-100 text-tg-blue-deep ring-1 ring-slate-200">Copy code</button>
                  <button onClick={() => patchRoom({ resetCode: true }, "Room code reset. The old code no longer works.")}
                    className="btn btn-sm bg-slate-100 text-red-600 ring-1 ring-slate-200">Reset code</button>
                </div>
              )}
              {roomAdmin && (
                <div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold">
                  <button onClick={() => patchRoom({ joinRule: "free" }, "Anyone with the code can now join freely.")}
                    className={roomInfo.joinRule === "free" ? "btn btn-primary btn-sm" : "btn btn-sm bg-slate-100 text-tg-blue-deep ring-1 ring-slate-200"}>Anyone with code joins freely</button>
                  <button onClick={() => patchRoom({ joinRule: "request" }, "New people must now request; a room admin accepts them.")}
                    className={roomInfo.joinRule === "request" ? "btn btn-primary btn-sm" : "btn btn-sm bg-slate-100 text-tg-blue-deep ring-1 ring-slate-200"}>I accept join requests</button>
                  {roomInfo.active
                    ? <button onClick={() => patchRoom({ active: false }, "Group locked. Only admins can send messages; members can read and people can still join or request.")}
                        className="btn btn-sm bg-amber-600 text-white">Lock group</button>
                    : <button onClick={() => patchRoom({ active: true }, "Group unlocked. All members can send messages again.")}
                        className="btn btn-sm bg-emerald-600 text-white">Unlock group</button>}
                  <button onClick={deleteRoom} className="btn btn-sm bg-red-600 text-white">Delete group</button>
                </div>
              )}
              {roomAdmin && roomRequests.length > 0 && (
                <div className="mt-3">
                  <p className="text-xs font-extrabold text-amber-800">Join requests ({roomRequests.length})</p>
                  {roomRequests.map((r) => (
                    <div key={r.userId} className="mt-1 flex items-center gap-2 text-sm">
                      <span className="min-w-0 flex-1 truncate">{r.name}</span>
                      <button onClick={() => roomAction("accept", r.userId)} className="btn btn-primary btn-sm">Accept</button>
                      <button onClick={() => roomAction("reject", r.userId)} className="btn btn-sm bg-slate-100 text-red-600 ring-1 ring-slate-200">Reject</button>
                    </div>
                  ))}
                </div>
              )}
              <div className="mt-3">
                <p className="text-xs font-extrabold text-slate-700">Members ({roomMembers.length})</p>
                {roomMembers.map((m) => (
                  <div key={m.userId} className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">{m.name}{m.mine ? " (you)" : ""} · {m.role}</span>
                    {roomAdmin && !m.mine && m.role === "member" && (
                      <button onClick={() => roomAction("promote", m.userId)} className="text-[11px] font-bold text-tg-blue-deep">Make admin</button>
                    )}
                    {roomInfo.myRole === "owner" && !m.mine && m.role === "admin" && (
                      <button onClick={() => roomAction("demote", m.userId)} className="text-[11px] font-bold text-slate-600">Remove admin</button>
                    )}
                    {roomAdmin && !m.mine && (roomInfo.myRole === "owner" ? m.role !== "owner" : m.role === "member") && (
                      <button onClick={() => roomAction("remove", m.userId, `Remove ${m.name} from this room?`)}
                        className="text-[11px] font-bold text-red-600">Remove</button>
                    )}
                  </div>
                ))}
              </div>
              <button onClick={() => roomAction("leave", undefined,
                roomInfo.myRole === "owner"
                  ? "Leave this room? Admin passes to the oldest remaining admin or member."
                  : "Leave this room?")}
                className="mt-3 text-xs font-bold text-red-600">Leave room</button>
            </div>
          )}
        </div>
      )}
      {inDm && (
        <div className="mt-3 shrink-0 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
          <div className="flex items-center gap-3">
            <button onClick={backToInbox} className="text-xs font-bold text-tg-blue-deep">← Inbox</button>
            {dmFriend && <Avatar person={dmFriend} size={38} />}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-extrabold text-slate-900">{dmFriend?.name ?? "Friend"}</span>
              <span className="block truncate text-[11px] font-semibold text-slate-500">
                {dmTyping ? "typing…" : dmFriend?.course ?? "Direct message"}
              </span>
            </span>
            {dmFriend && (
              <span className="flex shrink-0 gap-2 text-[11px] font-bold">
                <button disabled={inboxBusy} onClick={() => inboxAction("unfriend", dmFriend.userId, `Remove ${dmFriend.name} from your friends? You will no longer be able to message each other.`)} className="text-slate-500">Unfriend</button>
                <button disabled={inboxBusy} onClick={() => inboxAction("block", dmFriend.userId, `Block ${dmFriend.name}? They cannot request or message you.`)} className="text-red-600">Block</button>
              </span>
            )}
          </div>
        </div>
      )}
      {section === "public" && announcement && (
        <div className="mt-3 shrink-0 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
          <p className="text-xs font-extrabold uppercase tracking-wide text-amber-700">Announcement</p>
          <p className="mt-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm font-semibold text-slate-900">{announcement}</p>
          {isAdmin && <button onClick={removeAnnouncement} className="mt-2 text-[11px] font-semibold text-red-600">Remove announcement</button>}
        </div>
      )}
      {section === "public" && isAdmin && (
        <div className="mt-3 flex shrink-0 gap-2">
          <textarea value={announcementDraft} onChange={(e) => setAnnouncementDraft(e.target.value)} maxLength={CHAT_ANNOUNCEMENT_MAX_LENGTH}
            rows={Math.min(5, Math.max(1, announcementDraft.split("\n").length))}
            placeholder="Admin: write a chatroom announcement… (lengthy is fine, up to 5,000 characters)" className="min-w-0 flex-1 resize-none overflow-y-auto rounded-2xl border border-amber-300 bg-white px-4 py-2 text-sm" />
          <button onClick={saveAnnouncement} disabled={!announcementDraft.trim()} className="btn btn-primary btn-sm">Publish</button>
        </div>
      )}
      {section === "public" && isAdmin && (
        <div className="mt-3 flex shrink-0 flex-wrap items-center gap-2 rounded-2xl bg-emerald-50 px-3 py-2 ring-1 ring-emerald-200">
          <span className="text-xs font-extrabold uppercase tracking-wide text-emerald-700">Tech Genius Bot</span>
          <span className="text-xs font-semibold text-slate-700">
            Welcome bot: {bot?.welcomeEnabled === false ? "Off" : "On"}
          </span>
          {bot?.welcomeEnabled === false
            ? <button onClick={() => controlBot("on")} className="btn btn-primary btn-sm">Turn on</button>
            : <button onClick={() => controlBot("off")} className="btn btn-sm bg-red-600 text-white">Turn off</button>}
        </div>
      )}
      {(section === "public" || inRoom) && pinned && (
        <div className="mt-3 flex shrink-0 items-center gap-2 rounded-2xl bg-tg-blue/5 px-3 py-2 ring-1 ring-tg-blue/20">
          <span aria-hidden className="text-sm">📌</span>
          <button type="button" onClick={() => jumpToOriginal(pinned.id)}
            className="min-w-0 flex-1 text-left" aria-label="Jump to pinned message">
            <span className="block text-[10px] font-extrabold uppercase tracking-wide text-tg-blue-deep">
              Pinned message{pinned.pinnedByName ? ` · pinned by ${pinned.pinnedByName}` : ""}
            </span>
            <span className="block truncate text-xs font-semibold text-slate-800">
              {pinned.name}{pinned.isBot ? " · BOT" : ""}: {pinned.preview}
            </span>
          </button>
          {canPin && (
            <button type="button" onClick={unpinCurrent} disabled={pinBusy}
              className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-red-600 ring-1 ring-slate-200 disabled:opacity-60">
              Unpin
            </button>
          )}
        </div>
      )}
      {(section === "public" || inRoom) && (<>
      <div ref={listRef} onScroll={(e) => { const el = e.currentTarget; nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 160; }}
        className="mt-3 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto rounded-3xl bg-gradient-to-b from-white to-slate-50 p-3 shadow-sm ring-1 ring-slate-200 sm:p-4">
        {hasMoreOlder && messages.length > 0 && (
          <button onClick={loadOlder} disabled={loadingOlder}
            className="self-center rounded-full bg-slate-100 px-4 py-1.5 text-xs font-semibold text-tg-blue-deep ring-1 ring-slate-200 disabled:opacity-60">
            {loadingOlder ? "Loading older messages…" : "Load older messages"}
          </button>
        )}
        {messages.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
            <p className="text-3xl" aria-hidden>💬</p>
            <p className="mt-2 text-sm font-bold text-slate-700">No messages yet</p>
            <p className="mt-0.5 text-xs text-slate-500">Start the conversation below.</p>
          </div>
        ) : messages.map((m, idx) => {
          const prev = messages[idx - 1];
          const newDay = !prev || dayLabel(prev.createdAt) !== dayLabel(m.createdAt);
          const grouped = Boolean(prev && !newDay && prev.name === m.name && prev.mine === m.mine && !prev.isBot === !m.isBot
            && new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60_000);
          return (<>
          {newDay && (
            <div key={`day-${m.id}`} className="self-center rounded-full bg-slate-100 px-3 py-1 text-[11px] font-extrabold text-slate-500 ring-1 ring-slate-200">
              {dayLabel(m.createdAt)}
            </div>
          )}
          <div key={m.id} id={`chat-msg-${m.id}`} className={`group relative flex max-w-[92%] items-end gap-2 sm:max-w-[80%] ${m.mine ? "self-end flex-row-reverse" : "self-start"} ${grouped ? "-mt-1" : ""}`}
            style={{ touchAction: "pan-y", transform: swipe?.id === m.id ? `translateX(${swipe.dx}px)` : undefined, transition: swipe?.id === m.id ? "none" : "transform 150ms ease" }}
            onPointerDown={(e) => onSwipeStart(m, e)} onPointerMove={(e) => onSwipeMove(m, e)}
            onPointerUp={() => onSwipeEnd(m)} onPointerCancel={() => onSwipeEnd(m)}
            onContextMenu={(e) => { e.preventDefault(); openMessageMenu(m); }}
            onClickCapture={(e) => { if (Date.now() - suppressClickRef.current < 400) { e.preventDefault(); e.stopPropagation(); } }}>
            {swipe?.id === m.id && swipe.dx > 8 && (
              <span aria-hidden className="absolute -left-9 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-tg-blue text-sm font-bold text-white"
                style={{ opacity: Math.min(1, swipe.dx / 56) }}>↩</span>
            )}
            {!m.mine && (grouped
              ? <span aria-hidden className="w-7 shrink-0" />
              : <span aria-hidden className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold text-white ${m.isBot ? "bg-emerald-600" : "bg-gradient-to-br from-tg-blue to-emerald-500"}`}>{m.isBot ? "TG" : initials(m.name)}</span>)}
            <div className={`min-w-0 ${m.mine ? "rounded-2xl rounded-br-sm bg-tg-blue px-3.5 py-2 text-white shadow-sm" : m.isBot ? "rounded-2xl rounded-bl-sm bg-emerald-50 px-3.5 py-2 text-slate-900 ring-1 ring-emerald-200" : "rounded-2xl rounded-bl-sm bg-slate-100 px-3.5 py-2 text-slate-900"}${highlightedId === m.id || (swipe?.id === m.id && swipe.dx >= 56) ? " ring-2 ring-amber-400" : ""}`}>
              {pinned?.id === m.id && (
                <p className={m.mine ? "mb-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white/80" : "mb-0.5 text-[10px] font-extrabold uppercase tracking-wide text-tg-blue-deep"}>📌 Pinned</p>
              )}
              {!m.mine && !grouped && !inDm && (
                <p className="flex items-center gap-1.5 text-xs font-bold text-tg-blue-deep">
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
              {m.voice && <VoiceNotePlayer messageId={m.id} duration={m.voice.duration} mine={m.mine} />}
              {m.file && (
                <a href={`/api/chat/${m.id}/file`} download={m.file.name}
                  className={m.mine ? "mb-1 flex items-center gap-2 rounded-xl bg-white/15 px-3 py-2" : "mb-1 flex items-center gap-2 rounded-xl bg-white px-3 py-2 ring-1 ring-slate-200"}>
                  <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-tg-blue text-[10px] font-extrabold uppercase text-white">
                    {(m.file.name.split(".").pop() ?? "file").slice(0, 4)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={m.mine ? "block truncate text-xs font-bold text-white" : "block truncate text-xs font-bold text-slate-900"}>{m.file.name}</span>
                    <span className={m.mine ? "block text-[11px] text-white/80" : "block text-[11px] text-slate-500"}>{m.file.sizeLabel} · Tap to download</span>
                  </span>
                </a>
              )}
              {m.body && (
                <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm">
                  {inRoom
                    ? linkifyChatText(m.body).map((seg, i) =>
                        seg.kind === "text"
                          ? <span key={i}>{seg.text}</span>
                          : <a key={i} href={seg.href}
                              {...(seg.kind === "link" ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                              className={m.mine ? "font-semibold text-white underline" : "font-semibold text-tg-blue-deep underline"}>{seg.text}</a>)
                    : m.body}
                </p>
              )}
              <p className={m.mine ? "mt-0.5 text-right text-[11px] text-white/70" : "mt-0.5 text-[11px] text-slate-400"}>
                {new Date(m.createdAt).toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })}
                {inDm && m.mine && m.readState && (
                  <span className={m.readState === "read" ? "ml-1 font-extrabold text-sky-200" : "ml-1"} aria-label={m.readState}>
                    {m.readState === "sent" ? "✓" : "✓✓"}
                  </span>
                )}
              </p>
            </div>
            {/* No visible action text on bubbles (owner rule):
                Reply/Pin/Delete/Report/Ban live only in the
                long-press popup. Desktop fallback is this
                hover/focus-only button; right-click also works. */}
            <div className={m.mine ? "mt-0.5 pr-1 text-right" : "mt-0.5 pl-9"}>
              <button onClick={() => setMenuMessage(m)} aria-label="Message actions"
                title="Message actions (or long-press / right-click the message)"
                className="rounded-full px-1.5 text-[13px] font-extrabold leading-none text-slate-500 opacity-0 ring-1 ring-slate-200 transition hover:bg-white hover:text-tg-blue-deep focus:bg-white focus:opacity-100 group-hover:opacity-100">
                ⋯
              </button>
            </div>
          </div>
          </>);
        })}
        {inDm && dmTyping && (
          <p className="self-start rounded-2xl rounded-bl-sm bg-slate-100 px-3.5 py-2 text-xs font-semibold italic text-slate-500">
            {dmFriend?.name ?? "Friend"} is typing…
          </p>
        )}
        <div ref={bottomRef} />
      </div>
      {error && <p className="mt-2 shrink-0 text-sm font-semibold text-red-600">{error}</p>}
      {notice && <p className="mt-2 shrink-0 text-sm font-semibold text-emerald-700">{notice}</p>}
      {lockedMember && !banned ? (
        <div className="mt-3 shrink-0 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
          <p className="text-sm font-semibold text-amber-800">
            This group is locked. Only admins can send messages.
          </p>
        </div>
      ) : banned ? (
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
            <p className="line-clamp-2 text-xs text-slate-600">{replyTo.body || (replyTo.voice ? "🎙 Voice note" : "Image")}</p>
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
      {attachFile && (
        <div className="mt-3 flex shrink-0 items-center gap-3 rounded-2xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
          <span className="min-w-0 flex-1 truncate text-xs font-bold text-slate-900">{attachFile.name}</span>
          <span className="text-[11px] text-slate-500">{(attachFile.size / (1024 * 1024)).toFixed(1)} MB</span>
          <button onClick={() => setAttachFile(null)} className="text-xs font-semibold text-red-600">Remove file</button>
        </div>
      )}
      {recording && (
        <div className="mt-3 flex shrink-0 items-center gap-3 rounded-2xl bg-red-50 px-3 py-2 ring-1 ring-red-200">
          <span className="h-3 w-3 shrink-0 animate-pulse rounded-full bg-red-600" aria-hidden />
          <span className="min-w-0 flex-1 text-sm font-bold text-red-700">
            Recording voice note… {formatVoiceTime(recordSeconds)} / 10:00
          </span>
          <button onClick={cancelRecording} className="text-xs font-bold text-slate-600">Cancel</button>
          <button onClick={stopRecording} className="btn btn-primary btn-sm">Stop</button>
        </div>
      )}
      {voiceFile && voicePreview && !recording && (
        <div className="mt-3 flex shrink-0 flex-wrap items-center gap-3 rounded-2xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
          <span className="text-xs font-bold text-slate-900">🎙 Voice note · {formatVoiceTime(voiceDuration)}</span>
          <audio src={voicePreview} controls className="h-9 min-w-0 flex-1" />
          <button onClick={clearVoice} className="text-xs font-semibold text-red-600">Discard</button>
        </div>
      )}
      <div className="mt-3 flex shrink-0 gap-2">
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
          onChange={(e) => pickImage(e.target.files?.[0] ?? null)} />
        <input ref={attachRef} type="file" className="hidden"
          onChange={(e) => { pickAttach(e.target.files?.[0] ?? null); e.target.value = ""; }} />
        {inRoom
          ? <button onClick={() => attachRef.current?.click()} disabled={sending} aria-label="Attach file"
              className="rounded-full bg-slate-100 px-3 py-2.5 text-sm font-semibold text-tg-blue-deep ring-1 ring-slate-200 disabled:opacity-60">Attach</button>
          : <button onClick={() => fileRef.current?.click()} disabled={sending} aria-label="Attach image"
              className="rounded-full bg-slate-100 px-3 py-2.5 text-sm font-semibold text-tg-blue-deep ring-1 ring-slate-200 disabled:opacity-60">Image</button>}
        <button onClick={() => { if (!recording) void startRecording(); }} disabled={sending || recording}
          aria-label="Record a voice note" title="Record a voice note"
          className="rounded-full bg-slate-100 px-3 py-2.5 text-sm font-semibold text-tg-blue-deep ring-1 ring-slate-200 disabled:opacity-60">🎙</button>
        <textarea ref={inputRef} value={draft} onChange={(e) => {
            setDraft(e.target.value);
            if (inDm && activeRoomId && Date.now() - lastTypingRef.current > 3000) {
              lastTypingRef.current = Date.now();
              void fetch("/api/chat/typing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ roomId: activeRoomId }) }).catch(() => {});
            }
          }} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
          rows={Math.min(6, Math.max(1, draft.split("\n").length))}
          maxLength={isAdmin ? CHAT_ADMIN_MAX_LENGTH : CHAT_MAX_LENGTH} placeholder={replyTo ? "Write your reply…" : imageFile || attachFile || voiceFile ? "Add a caption (optional)…" : isAdmin ? "Write a message… (admin: lengthy is fine)" : "Write a message…"} className="min-w-0 flex-1 resize-none overflow-y-auto rounded-3xl border border-slate-300 bg-white px-4 py-2.5 text-sm shadow-sm outline-none focus:border-tg-blue focus:ring-2 focus:ring-tg-blue/20" />
        <button onClick={send} disabled={sending || recording || (!inRoom && waitSeconds > 0) || (!draft.trim() && !imageFile && !attachFile && !voiceFile)} className="btn btn-primary btn-sm">{sending ? "Sending…" : !inRoom && waitSeconds > 0 ? `Wait ${waitSeconds}s` : "Send"}</button>
      </div>
      </>)}
      </>)}

      {menuMessage && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-3 sm:items-center"
          role="dialog" aria-modal="true" aria-label="Message actions"
          onClick={() => setMenuMessage(null)}>
          <div className="w-full max-w-sm rounded-3xl bg-white p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}>
            <p className="text-xs font-extrabold uppercase tracking-wide text-tg-blue-deep">
              {menuMessage.mine ? "Your message" : `Message from ${menuMessage.name}`}
              {pinned?.id === menuMessage.id ? " · 📌 Pinned" : ""}
            </p>
            <p className="mt-1 line-clamp-3 break-words text-sm text-slate-700">
              {menuMessage.body || (menuMessage.voice ? "🎙 Voice note" : menuMessage.file ? `📎 ${menuMessage.file.name}` : "🖼 Image")}
            </p>
            <div className="mt-3 grid gap-1">
              {!banned && !lockedMember && (
                <button className="rounded-xl px-3 py-2.5 text-left text-sm font-bold text-slate-800 hover:bg-slate-100"
                  onClick={() => { const m = menuMessage; setMenuMessage(null); startReply(m); }}>↩ Reply</button>
              )}
              {canPin && (
                <button disabled={pinBusy} className="rounded-xl px-3 py-2.5 text-left text-sm font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-60"
                  onClick={() => togglePin(menuMessage)}>
                  {pinned?.id === menuMessage.id
                    ? "📌 Unpin message"
                    : pinned
                      ? "📌 Pin message (replaces current pin)"
                      : "📌 Pin message"}
                </button>
              )}
              {(menuMessage.mine || isAdmin || (inPrivateRoom && roomAdmin)) && (
                <button className="rounded-xl px-3 py-2.5 text-left text-sm font-bold text-red-600 hover:bg-red-50"
                  onClick={() => { const id = menuMessage.id; setMenuMessage(null); act(id, "delete"); }}>🗑 Delete</button>
              )}
              {!menuMessage.mine && (
                <button className="rounded-xl px-3 py-2.5 text-left text-sm font-bold text-slate-800 hover:bg-slate-100"
                  onClick={() => { const id = menuMessage.id; setMenuMessage(null); act(id, "report"); }}>⚑ Report</button>
              )}
              {isAdmin && !menuMessage.mine && !menuMessage.isBot && menuMessage.authorId && (
                <button className="rounded-xl px-3 py-2.5 text-left text-sm font-bold text-red-700 hover:bg-red-50"
                  onClick={() => { const m = menuMessage; setMenuMessage(null); banUser(m.authorId!, m.name); }}>⛔ Ban {menuMessage.name}</button>
              )}
              <button className="rounded-xl px-3 py-2.5 text-left text-sm font-bold text-slate-500 hover:bg-slate-100"
                onClick={() => setMenuMessage(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
