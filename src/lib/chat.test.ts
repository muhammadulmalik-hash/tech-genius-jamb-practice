import { describe, expect, it } from "vitest";
import { CHAT_BANNED_MESSAGE, CHAT_COOLDOWN_MS, CHAT_DELETED_QUOTE, canDeleteChatMessage, canPostToChat, canReplyToChat, chatAnnouncementUnread, chatCooldownRetryAfterSeconds, countChatUnread, formatChatUnreadBadge, nextChatReadState, validateChatReadMark, chatImageAccessible, chatQuoteView, mergeChatMessages, splitChatPage, validateChatAnnouncement, validateChatBanReason, validateChatBanTarget, validateChatCaption, validateChatImage, validateChatMessage, validateChatReplyTarget, type ChatMessageView } from "./chat";

describe("validateChatMessage", () => {
  it("accepts and tidies a normal message", () => {
    expect(validateChatMessage({ body: "  Who  is revising Physics? " })).toEqual({
      ok: true, body: "Who is revising Physics?",
    });
  });
  it("rejects empty and over-long messages", () => {
    expect(validateChatMessage({ body: "   " }).ok).toBe(false);
    expect(validateChatMessage({ body: "a".repeat(501) }).ok).toBe(false);
    expect(validateChatMessage(null).ok).toBe(false);
  });
  it("admin may drop lengthy messages, students stay at 500", () => {
    const long = "Admin update.\n\n" + "Details for everyone. ".repeat(200);
    expect(long.length).toBeGreaterThan(500);
    expect(validateChatMessage({ body: long }).ok).toBe(false);
    const ok = validateChatMessage({ body: long }, { isAdmin: true });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.body).toContain("\n\n");
    expect(validateChatMessage({ body: "a".repeat(10_000) }, { isAdmin: true }).ok).toBe(true);
    expect(validateChatMessage({ body: "a".repeat(10_001) }, { isAdmin: true }).ok).toBe(false);
    // Admin caption with attachment gets the same lengthy allowance.
    expect(validateChatCaption("c".repeat(2_000), true, { isAdmin: true }).ok).toBe(true);
    expect(validateChatCaption("c".repeat(501), true).ok).toBe(false);
  });
  it("preserves line breaks, collapses excess blank lines", () => {
    expect(validateChatMessage({ body: "Line one\n\n\n\nLine   two" })).toEqual({
      ok: true, body: "Line one\n\nLine two",
    });
  });
  it("rejects links and phone numbers (spam brake)", () => {
    expect(validateChatMessage({ body: "join www.example.com now" }).ok).toBe(false);
    expect(validateChatMessage({ body: "call 0803 123 4567" }).ok).toBe(false);
  });
});

describe("chatCooldownRetryAfterSeconds (one message every 10 seconds)", () => {
  const sentAt = new Date("2026-12-14T07:40:00.000Z");

  it("allows the first message and one exactly 10 seconds later", () => {
    expect(CHAT_COOLDOWN_MS).toBe(10_000);
    expect(chatCooldownRetryAfterSeconds(null, sentAt.getTime())).toBe(0);
    expect(chatCooldownRetryAfterSeconds(undefined, sentAt.getTime())).toBe(0);
    expect(chatCooldownRetryAfterSeconds(sentAt, sentAt.getTime() + 10_000)).toBe(0);
    expect(chatCooldownRetryAfterSeconds(sentAt, sentAt.getTime() + 11_000)).toBe(0);
  });

  it("makes the user wait out the rest of the 10 seconds", () => {
    expect(chatCooldownRetryAfterSeconds(sentAt, sentAt.getTime())).toBe(10);
    expect(chatCooldownRetryAfterSeconds(sentAt, sentAt.getTime() + 1_000)).toBe(9);
    expect(chatCooldownRetryAfterSeconds(sentAt, sentAt.getTime() + 9_000)).toBe(1);
    // Part-seconds round up, so the wait is never understated.
    expect(chatCooldownRetryAfterSeconds(sentAt, sentAt.getTime() + 9_500)).toBe(1);
  });
});

describe("splitChatPage (older-message pagination)", () => {
  it("reports more older messages only when the extra row exists", () => {
    const rows = Array.from({ length: 101 }, (_, i) => 101 - i);
    const page = splitChatPage(rows, 100);
    expect(page.rows).toHaveLength(100);
    expect(page.rows[0]).toBe(101);
    expect(page.hasMore).toBe(true);
    expect(splitChatPage(rows.slice(0, 100), 100)).toEqual({ rows: rows.slice(0, 100), hasMore: false });
    expect(splitChatPage([], 100)).toEqual({ rows: [], hasMore: false });
  });
});

describe("mergeChatMessages (poll refresh keeps loaded history)", () => {
  const msg = (id: string, minute: number): ChatMessageView => ({
    id, body: id, name: "Student", mine: false,
    createdAt: new Date(Date.UTC(2026, 11, 14, 12, minute)).toISOString(),
  });

  it("keeps older loaded messages, adds new ones, dedupes overlap", () => {
    const onScreen = [msg("a", 1), msg("b", 2), msg("c", 3)];
    const latestPoll = [msg("b", 2), msg("c", 3), msg("d", 4)];
    expect(mergeChatMessages(onScreen, latestPoll).map((m) => m.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("prepends an older batch in chronological order", () => {
    const onScreen = [msg("c", 3), msg("d", 4)];
    const olderBatch = [msg("a", 1), msg("b", 2)];
    expect(mergeChatMessages(onScreen, olderBatch).map((m) => m.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("scope guard: public never merges into a private room (2026-12-15 leak)", () => {
    const pub = { ...msg("pub1", 1), roomId: null };
    const priv = { ...msg("priv1", 2), roomId: "room-a" };
    // Stale public poll landing after switching to room-a.
    expect(mergeChatMessages([priv], [pub], [], "room-a").map((m) => m.id)).toEqual(["priv1"]);
    // Public leftovers already on screen are purged too.
    expect(mergeChatMessages([pub, priv], [priv], [], "room-a").map((m) => m.id)).toEqual(["priv1"]);
  });

  it("scope guard: private never merges into public, room never into room", () => {
    const pub = { ...msg("pub1", 1), roomId: null };
    const a = { ...msg("a1", 2), roomId: "room-a" };
    const b = { ...msg("b1", 3), roomId: "room-b" };
    expect(mergeChatMessages([pub], [a], [], null).map((m) => m.id)).toEqual(["pub1"]);
    expect(mergeChatMessages([b], [a], [], "room-b").map((m) => m.id)).toEqual(["b1"]);
    expect(mergeChatMessages([], [pub, a, b], [], "room-a").map((m) => m.id)).toEqual(["a1"]);
  });

  it("removes recently deleted messages wherever they sit", () => {
    const onScreen = [msg("a", 1), msg("b", 2), msg("c", 3)];
    expect(mergeChatMessages(onScreen, [msg("c", 3)], ["a"]).map((m) => m.id)).toEqual(["b", "c"]);
    // A deleted id in the incoming batch never reappears either.
    expect(mergeChatMessages(onScreen, [msg("a", 1)], ["a"]).map((m) => m.id)).toEqual(["b", "c"]);
  });
});

describe("chat image uploads (images only)", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
  it("accepts JPG/PNG by magic bytes", () => {
    expect(validateChatImage(jpeg)).toEqual({ ok: true, type: "image/jpeg" });
    expect(validateChatImage(png)).toEqual({ ok: true, type: "image/png" });
  });
  it("rejects disguised files and oversize images", () => {
    expect(validateChatImage(new TextEncoder().encode("%PDF-1.7 fake")).ok).toBe(false);
    const big = new Uint8Array(2 * 1024 * 1024 + 1); big.set([0xff, 0xd8, 0xff]);
    expect(validateChatImage(big).ok).toBe(false);
    expect(validateChatImage(new Uint8Array()).ok).toBe(false);
  });
  it("caption may be empty only with an image; caption rules still apply", () => {
    expect(validateChatCaption("", true)).toEqual({ ok: true, body: "" });
    expect(validateChatCaption("", false).ok).toBe(false);
    expect(validateChatCaption("see www.example.com", true).ok).toBe(false);
    expect(validateChatCaption("call 0803 123 4567", true).ok).toBe(false);
    expect(validateChatCaption("my working", true)).toEqual({ ok: true, body: "my working" });
  });
  it("deleted message images are inaccessible", () => {
    expect(chatImageAccessible({ deletedAt: null, imageType: "image/jpeg" })).toBe(true);
    expect(chatImageAccessible({ deletedAt: new Date(), imageType: "image/jpeg" })).toBe(false);
    expect(chatImageAccessible({ deletedAt: null, imageType: null })).toBe(false);
    expect(chatImageAccessible(null)).toBe(false);
  });
});

describe("chat permissions and announcement", () => {
  it("only author or admin can delete; other students report only", () => {
    expect(canDeleteChatMessage("a", false, "a")).toBe(true);
    expect(canDeleteChatMessage("b", false, "a")).toBe(false);
    expect(canDeleteChatMessage("b", true, "a")).toBe(true);
  });
  it("announcement is length-limited plain text", () => {
    expect(validateChatAnnouncement({ body: "  Mock league Saturday  " })).toEqual({ ok: true, body: "Mock league Saturday" });
    expect(validateChatAnnouncement({ body: "" }).ok).toBe(false);
    expect(validateChatAnnouncement({ body: "a".repeat(501) }).ok).toBe(true);
    expect(validateChatAnnouncement({ body: "a".repeat(5001) }).ok).toBe(false);
  });
});

describe("chatroom posting ban (read-only)", () => {
  it("banned user cannot post; unbanned user can post again", () => {
    expect(canPostToChat({ id: "ban1" })).toBe(false);
    expect(canPostToChat(null)).toBe(true);
    expect(canPostToChat(undefined)).toBe(true);
    expect(CHAT_BANNED_MESSAGE).toContain("banned from posting");
  });
  it("only admin can ban; never self, never another admin", () => {
    expect(validateChatBanTarget({ actorId: "s1", actorIsAdmin: false, targetId: "s2", targetIsAdmin: false }))
      .toEqual({ ok: false, error: "Only an admin can ban a user.", status: 403 });
    expect(validateChatBanTarget({ actorId: "a1", actorIsAdmin: true, targetId: "a1", targetIsAdmin: true }).ok).toBe(false);
    expect(validateChatBanTarget({ actorId: "a1", actorIsAdmin: true, targetId: "a2", targetIsAdmin: true }).ok).toBe(false);
    expect(validateChatBanTarget({ actorId: "a1", actorIsAdmin: true, targetId: "s2", targetIsAdmin: false }))
      .toEqual({ ok: true });
  });
  it("ban reason is optional and length-limited", () => {
    expect(validateChatBanReason(undefined)).toEqual({ ok: true, reason: null });
    expect(validateChatBanReason("  spam  ")).toEqual({ ok: true, reason: "spam" });
    expect(validateChatBanReason("a".repeat(301)).ok).toBe(false);
  });
});

describe("swipe-to-reply quotes", () => {
  const original = { id: "m1", body: "Who is revising Physics tonight?", imageType: null, deletedAt: null, name: "Ada" };
  it("reply target is optional but must be a sane id", () => {
    expect(validateChatReplyTarget(undefined)).toEqual({ ok: true, replyToId: null });
    expect(validateChatReplyTarget("")).toEqual({ ok: true, replyToId: null });
    expect(validateChatReplyTarget("m1")).toEqual({ ok: true, replyToId: "m1" });
    expect(validateChatReplyTarget(42).ok).toBe(false);
    expect(validateChatReplyTarget("x".repeat(101)).ok).toBe(false);
  });
  it("quote shows author and excerpt, image messages quote as Image with thumbnail flag", () => {
    expect(chatQuoteView(original)).toEqual({
      id: "m1", name: "Ada", excerpt: "Who is revising Physics tonight?", hasImage: false, deleted: false,
    });
    expect(chatQuoteView({ ...original, body: "", imageType: "image/jpeg" })).toEqual({
      id: "m1", name: "Ada", excerpt: "Image", hasImage: true, deleted: false,
    });
    const long = chatQuoteView({ ...original, body: "a".repeat(300) });
    expect(long.excerpt.length).toBeLessThanOrEqual(141);
    expect(long.excerpt.endsWith("…")).toBe(true);
  });
  it("deleted or missing original is fully redacted", () => {
    const deleted = chatQuoteView({ ...original, imageType: "image/jpeg", deletedAt: new Date() });
    expect(deleted).toEqual({ id: "m1", name: "", excerpt: CHAT_DELETED_QUOTE, hasImage: false, deleted: true });
    expect(chatQuoteView(null)).toEqual({ id: "", name: "", excerpt: CHAT_DELETED_QUOTE, hasImage: false, deleted: true });
  });
  it("banned user cannot reply (replying is posting, server returns 403)", () => {
    expect(canReplyToChat({ id: "ban1" })).toBe(false);
    expect(canReplyToChat(null)).toBe(true);
  });
  it("refresh redacts a quote whose original was just deleted", () => {
    const reply: ChatMessageView = {
      id: "m2", body: "Me!", name: "Bola", mine: false,
      createdAt: "2026-12-14T12:02:00.000Z",
      replyTo: { id: "m1", name: "Ada", excerpt: "Who is revising Physics tonight?", hasImage: false, deleted: false },
    };
    const merged = mergeChatMessages([reply], [], ["m1"]);
    expect(merged[0].replyTo).toEqual({
      id: "m1", name: "", excerpt: CHAT_DELETED_QUOTE, hasImage: false, deleted: true,
    });
  });
});

describe("chatroom unread badge", () => {
  const readAt = new Date("2026-12-14T19:00:00.000Z");
  const msg = (userId: string, minutesAfter: number, deleted = false) => ({
    userId,
    deletedAt: deleted ? new Date(readAt.getTime() + minutesAfter * 60_000) : null,
    createdAt: new Date(readAt.getTime() + minutesAfter * 60_000),
  });

  it("counts only other students' live messages after the read point", () => {
    const messages = [
      msg("ada", -5),        // before read point
      msg("ada", 1),         // unread
      msg("me", 2),          // own message never badges sender
      msg("bola", 3, true),  // deleted does not count
      msg("bola", 4),        // unread
    ];
    expect(countChatUnread(messages, "me", readAt)).toBe(2);
    // A new message increments others, not the sender.
    expect(countChatUnread([...messages, msg("me", 5)], "me", readAt)).toBe(2);
    expect(countChatUnread([...messages, msg("me", 5)], "ada", readAt)).toBe(3);
  });

  it("badges a never-opened account for available messages", () => {
    // Brand-new account: no read point, existing messages
    // from other students are all unread; own and deleted
    // messages still never count.
    const messages = [
      msg("ada", -30), msg("bola", -10), msg("me", -5), msg("ada", -1, true),
    ];
    expect(countChatUnread(messages, "me", null)).toBe(2);
    expect(countChatUnread(messages, "ada", null)).toBe(2);
    // After opening the chatroom and marking read, cleared;
    // a later message badges again.
    expect(countChatUnread(messages, "me", readAt)).toBe(0);
    expect(countChatUnread([...messages, msg("ada", 2)], "me", readAt)).toBe(1);
    // An existing announcement is unseen until first open.
    const announcement = { updatedAt: new Date(readAt.getTime() - 60_000), updatedById: "admin" };
    expect(chatAnnouncementUnread(announcement, "me", null)).toBe(true);
    expect(chatAnnouncementUnread(announcement, "admin", null)).toBe(false);
  });

  it("badges a new announcement except for the admin who posted it", () => {
    const announcement = { updatedAt: new Date(readAt.getTime() + 60_000), updatedById: "admin" };
    expect(chatAnnouncementUnread(announcement, "me", readAt)).toBe(true);
    expect(chatAnnouncementUnread(announcement, "admin", readAt)).toBe(false);
    expect(chatAnnouncementUnread(null, "me", readAt)).toBe(false);
    expect(chatAnnouncementUnread(
      { updatedAt: readAt, updatedById: "admin" }, "me", readAt)).toBe(false);
  });

  it("formats the badge with a 99+ cap and hides zero", () => {
    expect(formatChatUnreadBadge(0)).toBeNull();
    expect(formatChatUnreadBadge(3)).toBe("3");
    expect(formatChatUnreadBadge(99)).toBe("99");
    expect(formatChatUnreadBadge(100)).toBe("99+");
    expect(formatChatUnreadBadge(500)).toBe("99+");
  });

  it("mark-read clears and never moves a point backwards", () => {
    const existing = { lastReadAt: readAt, announcementReadAt: readAt };
    const later = new Date(readAt.getTime() + 10 * 60_000);
    const cleared = nextChatReadState(existing, { through: later, announcementThrough: later });
    expect(cleared).toEqual({ lastReadAt: later, announcementReadAt: later });
    // A stale tab marking an older point cannot resurrect it.
    expect(nextChatReadState(cleared, { through: readAt, announcementThrough: null }))
      .toEqual(cleared);
    // First-ever mark baselines the missing field at now.
    expect(nextChatReadState(null, { through: later, announcementThrough: null }, readAt))
      .toEqual({ lastReadAt: later, announcementReadAt: readAt });
  });

  it("validates mark-read dates and clamps future clock skew", () => {
    const now = new Date("2026-12-14T19:30:00.000Z");
    expect(validateChatReadMark({ through: "2026-12-14T19:29:00.000Z" }, now))
      .toEqual({ ok: true, mark: { through: new Date("2026-12-14T19:29:00.000Z"), announcementThrough: null } });
    expect(validateChatReadMark({ through: "2026-12-14T20:30:00.000Z" }, now))
      .toEqual({ ok: true, mark: { through: now, announcementThrough: null } });
    expect(validateChatReadMark({}, now).ok).toBe(false);
    expect(validateChatReadMark({ through: "not-a-date" }, now).ok).toBe(false);
    expect(validateChatReadMark(null, now).ok).toBe(false);
  });
});

describe("voice notes (replacing group calls, 2026-12-15)", () => {
  const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3]);
  const ogg = new Uint8Array([...Buffer.from("OggS"), 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  const m4a = new Uint8Array([0, 0, 0, 24, ...Buffer.from("ftypM4A "), 0, 0, 0, 0]);
  it("accepts webm/ogg/mp4 recordings by magic bytes", async () => {
    const { validateChatVoice } = await import("./chat");
    expect(validateChatVoice(webm, "12")).toEqual({ ok: true, type: "audio/webm", duration: 12 });
    expect(validateChatVoice(ogg, 30)).toEqual({ ok: true, type: "audio/ogg", duration: 30 });
    expect(validateChatVoice(m4a, 5)).toEqual({ ok: true, type: "audio/mp4", duration: 5 });
  });
  it("refuses renamed non-audio, over-2-minute and oversize recordings", async () => {
    const { validateChatVoice, CHAT_MAX_VOICE_BYTES } = await import("./chat");
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
    expect(validateChatVoice(png, 10).ok).toBe(false);
    expect(validateChatVoice(webm, 600).ok).toBe(true);
    expect(validateChatVoice(webm, 601).ok).toBe(false);
    expect(validateChatVoice(webm, 0).ok).toBe(false);
    expect(validateChatVoice(new Uint8Array(CHAT_MAX_VOICE_BYTES + 1), 10).ok).toBe(false);
  });
  it("deleted voice notes are not accessible; quotes name the voice note", async () => {
    const { chatVoiceAccessible } = await import("./chat");
    expect(chatVoiceAccessible({ deletedAt: null, voiceType: "audio/webm" })).toBe(true);
    expect(chatVoiceAccessible({ deletedAt: new Date(), voiceType: "audio/webm" })).toBe(false);
    expect(chatVoiceAccessible(null)).toBe(false);
    const quote = chatQuoteView({ id: "v1", body: "", imageType: null, voiceType: "audio/webm", deletedAt: null, name: "Ada" });
    expect(quote.excerpt).toBe("Voice note");
    expect(quote.hasVoice).toBe(true);
  });
  it("banned students cannot send voice notes (posting ban covers uploads)", () => {
    expect(canPostToChat({ id: "ban1" })).toBe(false);
    expect(canPostToChat(null)).toBe(true);
  });
});
