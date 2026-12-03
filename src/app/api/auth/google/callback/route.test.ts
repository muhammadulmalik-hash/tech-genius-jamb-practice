import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { GET } from "./route";
import { GOOGLE_NEXT_COOKIE, GOOGLE_STATE_COOKIE } from "@/lib/googleAuth";

const mocks = vi.hoisted(() => ({
  userFindFirst: vi.fn(),
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  userCreate: vi.fn(),
  limitFindUnique: vi.fn(),
  limitUpsert: vi.fn(),
  limitUpdate: vi.fn(),
  limitDeleteMany: vi.fn(),
  createSession: vi.fn(),
  cookieSet: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findFirst: mocks.userFindFirst,
      findUnique: mocks.userFindUnique,
      update: mocks.userUpdate,
      create: mocks.userCreate,
    },
    authRateLimit: {
      findUnique: mocks.limitFindUnique,
      upsert: mocks.limitUpsert,
      update: mocks.limitUpdate,
      deleteMany: mocks.limitDeleteMany,
    },
  },
}));

vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  createSession: mocks.createSession,
}));

let cookieStore: Record<string, string> = {};

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      cookieStore[name] !== undefined ? { value: cookieStore[name] } : undefined,
    set: (name: string, value: string, options?: Record<string, unknown>) => {
      cookieStore[name] = value;
      mocks.cookieSet(name, value, options);
    },
    delete: vi.fn(),
  })),
}));

const STATE = "a".repeat(64);

function tokenFetch() {
  return async (url: string | URL | Request) => {
    const target = String(url);
    if (target.includes("oauth2.googleapis.com/token")) {
      return new Response(JSON.stringify({ access_token: "ya29.token" }), { status: 200 });
    }
    if (target.includes("openidconnect.googleapis.com/v1/userinfo")) {
      return new Response(
        JSON.stringify({
          sub: "google-sub-123",
          email: "aisha@example.com",
          email_verified: true,
          name: "Aisha Bello",
        }),
        { status: 200 },
      );
    }
    throw new Error(`unexpected fetch: ${target}`);
  };
}

function get(query: string, ip = "203.0.113.7") {
  return GET(
    new Request(`https://example.com/api/auth/google/callback${query}`, {
      headers: { "x-forwarded-for": ip },
    }),
  );
}

describe("GET /api/auth/google/callback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cookieStore = { [GOOGLE_STATE_COOKIE]: STATE };
    vi.stubEnv("GOOGLE_CLIENT_ID", "test-client-id.apps.googleusercontent.com");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-client-secret");
    vi.stubGlobal("fetch", tokenFetch());
    mocks.userFindFirst.mockResolvedValue(null);
    mocks.userFindUnique.mockResolvedValue(null);
    mocks.userUpdate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "user-1",
      course: "Medicine",
      ...data,
    }));
    mocks.userCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "user-new",
      ...data,
    }));
    mocks.limitFindUnique.mockResolvedValue(null);
    mocks.limitUpsert.mockResolvedValue({});
    mocks.limitUpdate.mockResolvedValue({});
    mocks.limitDeleteMany.mockResolvedValue({ count: 1 });
    mocks.createSession.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("signs in a brand-new Google student straight to onboarding", async () => {
    const res = await get(`?code=auth-code&state=${STATE}`);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://example.com/onboarding");
    expect(mocks.createSession).toHaveBeenCalledWith("user-new");
    expect(mocks.userCreate).toHaveBeenCalledWith({
      data: {
        name: "Aisha Bello",
        email: "aisha@example.com",
        passwordHash: null,
        googleId: "google-sub-123",
        emailVerified: true,
      },
    });
    // The state cookie is cleared after use (set on the redirect
    // response itself, not through next/headers).
    const setCookies = res.headers.getSetCookie().join("; ");
    expect(setCookies).toContain("tg-jamb-google-state=;");
    expect(setCookies).toContain("Max-Age=0");
  });

  it("links Google to the same email's account instead of creating a duplicate", async () => {
    mocks.userFindUnique.mockResolvedValue({
      id: "user-1",
      email: "aisha@example.com",
      passwordHash: "scrypt$abc$def",
      emailVerified: true,
      course: "Medicine",
    });
    const res = await get(`?code=auth-code&state=${STATE}`);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://example.com/account");
    expect(mocks.userCreate).not.toHaveBeenCalled();
    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { googleId: "google-sub-123", emailVerified: true },
    });
    expect(mocks.createSession).toHaveBeenCalledWith("user-1");
  });

  it("sends an existing student with a course to their return path", async () => {
    mocks.userFindFirst.mockResolvedValue({ id: "user-1", course: "Medicine" });
    cookieStore[GOOGLE_NEXT_COOKIE] = "/mock?subjects=english";
    const res = await get(`?code=auth-code&state=${STATE}`);
    expect(res.headers.get("location")).toBe(
      "https://example.com/mock?subjects=english",
    );
  });

  it("ignores a return path that leaves the site", async () => {
    mocks.userFindFirst.mockResolvedValue({ id: "user-1", course: "Medicine" });
    cookieStore[GOOGLE_NEXT_COOKIE] = "https://evil.example.com";
    const res = await get(`?code=auth-code&state=${STATE}`);
    expect(res.headers.get("location")).toBe("https://example.com/account");
  });

  it("refuses a state that does not match the cookie, and counts the failure", async () => {
    const res = await get(`?code=auth-code&state=${"b".repeat(64)}`);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://example.com/signin?error=google-state");
    expect(mocks.createSession).not.toHaveBeenCalled();
    expect(mocks.limitUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { key: "google-callback:ip:203.0.113.7" },
      }),
    );
  });

  it("refuses a callback with no state cookie at all", async () => {
    cookieStore = {};
    const res = await get(`?code=auth-code&state=${STATE}`);
    expect(res.headers.get("location")).toBe("https://example.com/signin?error=google-state");
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("sends a student who cancelled at Google back without counting it", async () => {
    const res = await get(`?error=access_denied&state=${STATE}`);
    expect(res.headers.get("location")).toBe(
      "https://example.com/signin?error=google-cancelled",
    );
    expect(mocks.limitUpsert).not.toHaveBeenCalled();
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("refuses when Google will not exchange the code", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 })),
    );
    const res = await get(`?code=bad-code&state=${STATE}`);
    expect(res.headers.get("location")).toBe("https://example.com/signin?error=google-failed");
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("refuses when Google will not say who the token belongs to", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL | Request) => {
        if (String(url).includes("oauth2.googleapis.com/token")) {
          return new Response(JSON.stringify({ access_token: "ya29.token" }), { status: 200 });
        }
        return new Response(JSON.stringify({ error: "invalid_token" }), { status: 401 });
      }),
    );
    const res = await get(`?code=auth-code&state=${STATE}`);
    expect(res.headers.get("location")).toBe("https://example.com/signin?error=google-failed");
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("refuses when Google says the email is not verified", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL | Request) => {
        if (String(url).includes("oauth2.googleapis.com/token")) {
          return new Response(JSON.stringify({ access_token: "ya29.token" }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            sub: "google-sub-123",
            email: "aisha@example.com",
            email_verified: false,
          }),
          { status: 200 },
        );
      }),
    );
    const res = await get(`?code=auth-code&state=${STATE}`);
    expect(res.headers.get("location")).toBe(
      "https://example.com/signin?error=google-unverified",
    );
    expect(mocks.userCreate).not.toHaveBeenCalled();
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("blocks a caller who has failed too often", async () => {
    mocks.limitFindUnique.mockResolvedValue({
      key: "google-callback:ip:203.0.113.7",
      count: 30,
      windowStart: new Date(),
      blockedUntil: new Date(Date.now() + 10 * 60 * 1000),
    });
    const res = await get(`?code=auth-code&state=${STATE}`);
    expect(res.headers.get("location")).toContain(
      "https://example.com/signin?error=too-many-attempts",
    );
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("sends the student back when Google is not set up", async () => {
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "");
    const res = await get(`?code=auth-code&state=${STATE}`);
    expect(res.headers.get("location")).toBe(
      "https://example.com/signin?error=google-unavailable",
    );
    expect(mocks.createSession).not.toHaveBeenCalled();
  });
});
