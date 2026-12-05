import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { createHash } from "node:crypto";
import { GET } from "./route";

const mocks = vi.hoisted(() => ({
  handoffFindUnique: vi.fn(),
  handoffDelete: vi.fn(),
  createSession: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    googleAppHandoffToken: {
      findUnique: mocks.handoffFindUnique,
      delete: mocks.handoffDelete,
    },
  },
}));

vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  createSession: mocks.createSession,
}));

const TOKEN = "d".repeat(64);
const NOW = new Date();

function get(query: string) {
  return GET(new Request(`https://example.com/api/auth/google/app-finish${query}`));
}

describe("GET /api/auth/google/app-finish", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.handoffFindUnique.mockResolvedValue({
      id: "handoff-1",
      userId: "user-1",
      tokenHash: createHash("sha256").update(TOKEN).digest("hex"),
      destination: "/account",
      expiresAt: new Date(NOW.getTime() + 60 * 1000),
    });
    mocks.handoffDelete.mockResolvedValue({});
    mocks.createSession.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("creates the session and redirects to the stored destination", async () => {
    const res = await get(`?token=${TOKEN}`);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://example.com/account");
    expect(mocks.createSession).toHaveBeenCalledWith("user-1");
    // The token is consumed (deleted) as it is used.
    expect(mocks.handoffDelete).toHaveBeenCalledWith({ where: { id: "handoff-1" } });
  });

  it("redirects to the stored onboarding destination for a new student", async () => {
    mocks.handoffFindUnique.mockResolvedValue({
      id: "handoff-1",
      userId: "user-new",
      tokenHash: createHash("sha256").update(TOKEN).digest("hex"),
      destination: "/onboarding",
      expiresAt: new Date(NOW.getTime() + 60 * 1000),
    });
    const res = await get(`?token=${TOKEN}`);
    expect(res.headers.get("location")).toBe("https://example.com/onboarding");
    expect(mocks.createSession).toHaveBeenCalledWith("user-new");
  });

  it("ignores a stored destination that leaves the site", async () => {
    mocks.handoffFindUnique.mockResolvedValue({
      id: "handoff-1",
      userId: "user-1",
      tokenHash: createHash("sha256").update(TOKEN).digest("hex"),
      destination: "https://evil.example.com",
      expiresAt: new Date(NOW.getTime() + 60 * 1000),
    });
    const res = await get(`?token=${TOKEN}`);
    expect(res.headers.get("location")).toBe("https://example.com/account");
    expect(mocks.createSession).toHaveBeenCalledWith("user-1");
  });

  it("refuses a reused token: the second finish finds nothing to consume", async () => {
    const first = await get(`?token=${TOKEN}`);
    expect(first.status).toBe(307);
    expect(first.headers.get("location")).toBe("https://example.com/account");
    // The row is gone now — a replayed token is refused.
    mocks.handoffFindUnique.mockResolvedValue(null);
    const second = await get(`?token=${TOKEN}`);
    expect(second.headers.get("location")).toBe(
      "https://example.com/signin?error=google-state",
    );
    expect(mocks.createSession).toHaveBeenCalledTimes(1);
  });

  it("refuses an unknown token", async () => {
    mocks.handoffFindUnique.mockResolvedValue(null);
    const res = await get(`?token=${TOKEN}`);
    expect(res.headers.get("location")).toBe(
      "https://example.com/signin?error=google-state",
    );
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("refuses an expired token and deletes it", async () => {
    mocks.handoffFindUnique.mockResolvedValue({
      id: "handoff-1",
      userId: "user-1",
      tokenHash: createHash("sha256").update(TOKEN).digest("hex"),
      destination: "/account",
      expiresAt: new Date(NOW.getTime() - 1000),
    });
    const res = await get(`?token=${TOKEN}`);
    expect(res.headers.get("location")).toBe(
      "https://example.com/signin?error=google-state",
    );
    expect(mocks.handoffDelete).toHaveBeenCalledWith({ where: { id: "handoff-1" } });
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("refuses a finish with no token at all", async () => {
    const res = await get("");
    expect(res.headers.get("location")).toBe(
      "https://example.com/signin?error=google-state",
    );
    expect(mocks.createSession).not.toHaveBeenCalled();
  });
});
