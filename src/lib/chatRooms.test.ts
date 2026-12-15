import { describe, expect, it } from "vitest";
import {
  CHAT_ROOM_FILE_MAX_BYTES,
  canAdministerRoom,
  canManageRoomMember,
  canPostInRoom,
  chatRoomRequestCooldownLeftMs,
  countRoomUnread,
  looksLikeApk,
  nextRoomOwner,
  normalizeChatRoomCode,
  safeChatFileName,
  validateChatRoomDescription,
  validateChatRoomFile,
  validateChatRoomJoinRule,
  validateChatRoomName,
} from "./chatRooms";

/** Minimal ZIP with the given entry names (stored, no data). */
function zipWith(entries: string[]): Uint8Array {
  const parts: number[] = [];
  for (const name of entries) {
    const nameBytes = [...name].map((c) => c.charCodeAt(0));
    const header = new Uint8Array(30);
    header.set([0x50, 0x4b, 0x03, 0x04]);
    const view = new DataView(header.buffer);
    view.setUint16(26, nameBytes.length, true);
    parts.push(...header, ...nameBytes);
  }
  return new Uint8Array(parts);
}

describe("private room names and rules", () => {
  it("accepts a normal name and description", () => {
    expect(validateChatRoomName("  Physics   revision ")).toEqual({ ok: true, value: "Physics revision" });
    expect(validateChatRoomDescription("")).toEqual({ ok: true, value: "" });
  });
  it("rejects links and phone numbers in name/description", () => {
    expect(validateChatRoomName("join www.example.com").ok).toBe(false);
    expect(validateChatRoomDescription("call 08012345678").ok).toBe(false);
  });
  it("join rule is free or request only", () => {
    expect(validateChatRoomJoinRule("free")).toEqual({ ok: true, value: "free" });
    expect(validateChatRoomJoinRule("request")).toEqual({ ok: true, value: "request" });
    expect(validateChatRoomJoinRule("open").ok).toBe(false);
  });
  it("normalises join codes", () => {
    expect(normalizeChatRoomCode(" ab3d-ef78 ")).toBe("AB3DEF78");
    expect(normalizeChatRoomCode("x")).toBeNull();
    expect(normalizeChatRoomCode(42)).toBeNull();
  });
});

describe("room admin powers", () => {
  const base = { actorId: "a", targetId: "b" };
  it("owner removes/promotes/demotes, admin only plain members", () => {
    expect(canManageRoomMember({ ...base, actorRole: "owner", targetRole: "admin", action: "remove" })).toBe(true);
    expect(canManageRoomMember({ ...base, actorRole: "owner", targetRole: "admin", action: "demote" })).toBe(true);
    expect(canManageRoomMember({ ...base, actorRole: "admin", targetRole: "member", action: "remove" })).toBe(true);
    expect(canManageRoomMember({ ...base, actorRole: "admin", targetRole: "member", action: "promote" })).toBe(true);
    expect(canManageRoomMember({ ...base, actorRole: "admin", targetRole: "admin", action: "remove" })).toBe(false);
    expect(canManageRoomMember({ ...base, actorRole: "admin", targetRole: "owner", action: "remove" })).toBe(false);
    expect(canManageRoomMember({ ...base, actorRole: "admin", targetRole: "admin", action: "demote" })).toBe(false);
    expect(canManageRoomMember({ ...base, actorRole: "member", targetRole: "member", action: "remove" })).toBe(false);
    expect(canManageRoomMember({ actorRole: "owner", actorId: "a", targetRole: "owner", targetId: "a", action: "remove" })).toBe(false);
  });
  it("only owner/admin administer (lock/delete/settings)", () => {
    expect(canAdministerRoom("owner")).toBe(true);
    expect(canAdministerRoom("admin")).toBe(true);
    expect(canAdministerRoom("member")).toBe(false);
    expect(canAdministerRoom(null)).toBe(false);
  });
  it("locked group: only admins post, members read; unlock restores", () => {
    expect(canPostInRoom(false, "member")).toBe(false);
    expect(canPostInRoom(false, "admin")).toBe(true);
    expect(canPostInRoom(false, "owner")).toBe(true);
    expect(canPostInRoom(false, null)).toBe(false);
    expect(canPostInRoom(true, "member")).toBe(true);
  });
  it("owner leaving passes to oldest admin, else oldest member", () => {
    const t = (d: number) => new Date(2026, 11, d);
    const members = [
      { userId: "owner", role: "owner", joinedAt: t(1) },
      { userId: "m1", role: "member", joinedAt: t(2) },
      { userId: "a1", role: "admin", joinedAt: t(3) },
    ];
    expect(nextRoomOwner(members, "owner")?.userId).toBe("a1");
    expect(nextRoomOwner(members.filter((m) => m.userId !== "a1"), "owner")?.userId).toBe("m1");
    expect(nextRoomOwner([members[0]], "owner")).toBeNull();
  });
  it("rejected requests cool down for 24 hours", () => {
    const now = Date.now();
    expect(chatRoomRequestCooldownLeftMs({ status: "pending", updatedAt: new Date(now) }, now)).toBe(0);
    expect(chatRoomRequestCooldownLeftMs({ status: "rejected", updatedAt: new Date(now) }, now))
      .toBe(24 * 60 * 60 * 1000);
    expect(chatRoomRequestCooldownLeftMs(
      { status: "rejected", updatedAt: new Date(now - 25 * 60 * 60 * 1000) }, now)).toBe(0);
  });
  it("private unread counts other members after the read point", () => {
    const read = new Date(2026, 11, 15, 10);
    const msgs = [
      { userId: "me", deletedAt: null, createdAt: new Date(2026, 11, 15, 11) },
      { userId: "x", deletedAt: null, createdAt: new Date(2026, 11, 15, 9) },
      { userId: "x", deletedAt: null, createdAt: new Date(2026, 11, 15, 11) },
      { userId: "x", deletedAt: new Date(), createdAt: new Date(2026, 11, 15, 11) },
    ];
    expect(countRoomUnread(msgs, "me", read)).toBe(1);
  });
});

describe("private room files: all types except APK", () => {
  const bytes = new Uint8Array([1, 2, 3, 4]);
  it.each(["notes.pdf", "essay.docx", "photos.zip", "lecture.mp3", "clip.mp4", "sheet.xlsx", "page.html", "pic.svg"])(
    "accepts %s", (fileName) => {
      // A plain zip of documents is not an APK.
      const data = fileName.endsWith(".zip") ? zipWith(["notes.pdf", "a/b.txt"]) : bytes;
      expect(validateChatRoomFile({ fileName, bytes: data }).ok).toBe(true);
    });
  it("rejects .apk by extension", () => {
    expect(validateChatRoomFile({ fileName: "app.apk", bytes }).ok).toBe(false);
    expect(validateChatRoomFile({ fileName: "APP.APK", bytes }).ok).toBe(false);
  });
  it("rejects a renamed APK by content", () => {
    const apk = zipWith(["AndroidManifest.xml", "classes.dex", "resources.arsc"]);
    expect(looksLikeApk(apk)).toBe(true);
    expect(validateChatRoomFile({ fileName: "notes.zip", bytes: apk }).ok).toBe(false);
    expect(validateChatRoomFile({ fileName: "photo.jpg", bytes: apk }).ok).toBe(false);
  });
  it("rejects oversize and empty files", () => {
    expect(validateChatRoomFile({ fileName: "big.mp4", bytes: new Uint8Array(CHAT_ROOM_FILE_MAX_BYTES + 1) }).ok).toBe(false);
    expect(validateChatRoomFile({ fileName: "x.pdf", bytes: new Uint8Array(0) }).ok).toBe(false);
  });
  it("sanitises download filenames", () => {
    expect(safeChatFileName("../../etc/passwd")).toBe("passwd");
    expect(safeChatFileName('a"b\r\n.pdf')).toBe("a_b__.pdf");
    expect(safeChatFileName("")).toBe("file");
  });
});

import { linkifyChatText } from "./chatRooms";
import { validateChatCaption, validateChatMessage } from "./chat";

describe("links and phone numbers: private allowed, public blocked", () => {
  it("private accepts links and phone numbers", () => {
    expect(validateChatMessage(
      { body: "Notes at https://example.com/notes or call 08012345678" },
      { allowLinksAndPhones: true }).ok).toBe(true);
    expect(validateChatCaption("see www.example.com", false,
      { allowLinksAndPhones: true }).ok).toBe(true);
  });
  it("public still rejects links and phone numbers", () => {
    expect(validateChatMessage({ body: "see https://example.com" }).ok).toBe(false);
    expect(validateChatMessage({ body: "call 08012345678" }).ok).toBe(false);
    expect(validateChatCaption("www.example.com", false).ok).toBe(false);
  });
  it("linkifies links and phones, keeps the rest as text", () => {
    const segments = linkifyChatText("Go to https://example.com/a, or call +234 801 234 5678 now");
    expect(segments).toContainEqual({ kind: "link", text: "https://example.com/a", href: "https://example.com/a" });
    expect(segments.some((s) => s.kind === "phone" && s.href === "tel:+2348012345678")).toBe(true);
    expect(segments[0]).toEqual({ kind: "text", text: "Go to " });
  });
  it("bare domains get https href; plain text stays one segment", () => {
    expect(linkifyChatText("example.com")).toEqual([
      { kind: "link", text: "example.com", href: "https://example.com" },
    ]);
    expect(linkifyChatText("hello everyone")).toEqual([{ kind: "text", text: "hello everyone" }]);
  });
});
