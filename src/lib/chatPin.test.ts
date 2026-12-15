import { describe, expect, it } from "vitest";
import {
  canPinChatMessage, chatPinPreview, chatPinScopeKey, chatPinnedView,
} from "./chatPin";

describe("pin scope", () => {
  it("one pin key per public/room/DM scope", () => {
    expect(chatPinScopeKey(null)).toBe("public");
    expect(chatPinScopeKey(undefined)).toBe("public");
    expect(chatPinScopeKey("room1")).toBe("room:room1");
    expect(chatPinScopeKey("dm1")).toBe("room:dm1");
  });
});

describe("who may pin/unpin", () => {
  it("public: platform admin only", () => {
    expect(canPinChatMessage({ scopeKind: "public", isPlatformAdmin: true })).toBe(true);
    expect(canPinChatMessage({ scopeKind: "public", isPlatformAdmin: false })).toBe(false);
    expect(canPinChatMessage({ scopeKind: "public", isPlatformAdmin: false, roomRole: "owner" })).toBe(false);
  });
  it("private room: owner/admin only, platform admin alone is not enough", () => {
    expect(canPinChatMessage({ scopeKind: "group", isPlatformAdmin: false, roomRole: "owner" })).toBe(true);
    expect(canPinChatMessage({ scopeKind: "group", isPlatformAdmin: false, roomRole: "admin" })).toBe(true);
    expect(canPinChatMessage({ scopeKind: "group", isPlatformAdmin: false, roomRole: "member" })).toBe(false);
    expect(canPinChatMessage({ scopeKind: "group", isPlatformAdmin: true, roomRole: "member" })).toBe(false);
    expect(canPinChatMessage({ scopeKind: "group", isPlatformAdmin: false, roomRole: null })).toBe(false);
  });
  it("DM: either friend", () => {
    expect(canPinChatMessage({ scopeKind: "dm", isPlatformAdmin: false, roomRole: "member" })).toBe(true);
  });
  it("banned students cannot pin or unpin anywhere", () => {
    expect(canPinChatMessage({ scopeKind: "public", isPlatformAdmin: true, banned: true })).toBe(false);
    expect(canPinChatMessage({ scopeKind: "group", isPlatformAdmin: false, roomRole: "owner", banned: true })).toBe(false);
    expect(canPinChatMessage({ scopeKind: "dm", isPlatformAdmin: false, banned: true })).toBe(false);
  });
});

describe("pinned preview labels", () => {
  it("text, caption, voice, image and file", () => {
    expect(chatPinPreview({ body: "Mock on Saturday" })).toEqual({ kind: "text", preview: "Mock on Saturday" });
    expect(chatPinPreview({ body: "see this", imageType: "image/jpeg" }).preview).toBe("see this");
    expect(chatPinPreview({ body: "", voiceType: "audio/webm", voiceDuration: 65 }))
      .toEqual({ kind: "voice", preview: "🎙 Voice note · 1:05" });
    expect(chatPinPreview({ body: "", imageType: "image/png" })).toEqual({ kind: "image", preview: "🖼 Image" });
    expect(chatPinPreview({ body: "", fileName: "notes.pdf" })).toEqual({ kind: "file", preview: "📎 notes.pdf" });
  });
  it("long text is truncated", () => {
    const { preview } = chatPinPreview({ body: "x".repeat(200) });
    expect(preview.length).toBe(141);
    expect(preview.endsWith("…")).toBe(true);
  });
});

describe("pinned view safety", () => {
  const message = {
    id: "m1", body: "hello", roomId: "r1", imageType: null, voiceType: null,
    voiceDuration: null, fileName: null, deletedAt: null, isBot: false, name: "Ada",
  };
  it("shows a live in-scope pin", () => {
    expect(chatPinnedView({ messageId: "m1", pinnedByName: "Bola" }, message, "r1"))
      .toMatchObject({ id: "m1", name: "Ada", preview: "hello", pinnedByName: "Bola" });
  });
  it("deleted pinned message shows nothing (no leak)", () => {
    expect(chatPinnedView({ messageId: "m1" }, { ...message, deletedAt: new Date() }, "r1")).toBeNull();
  });
  it("cross-scope pin shows nothing", () => {
    expect(chatPinnedView({ messageId: "m1" }, message, null)).toBeNull();
    expect(chatPinnedView({ messageId: "m1" }, { ...message, roomId: null }, "r1")).toBeNull();
  });
  it("missing pin/message shows nothing", () => {
    expect(chatPinnedView(null, message, "r1")).toBeNull();
    expect(chatPinnedView({ messageId: "m1" }, null, "r1")).toBeNull();
    expect(chatPinnedView({ messageId: "other" }, message, "r1")).toBeNull();
  });
});
