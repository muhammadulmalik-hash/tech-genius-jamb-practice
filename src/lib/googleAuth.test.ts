import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  GOOGLE_STATE_COOKIE,
  buildGoogleAuthUrl,
  exchangeGoogleCode,
  fetchGoogleUserinfo,
  googleCallbackUrl,
  isGoogleConfigured,
  isSafeNextPath,
  newGoogleState,
  resolveGoogleAccount,
  statesMatch,
  type GoogleProfile,
} from "./googleAuth";

const mocks = vi.hoisted(() => ({
  userFindFirst: vi.fn(),
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  userCreate: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findFirst: mocks.userFindFirst,
      findUnique: mocks.userFindUnique,
      update: mocks.userUpdate,
      create: mocks.userCreate,
    },
  },
}));

function jsonResponse(body: unknown, ok = true): Response {
  return new Response(JSON.stringify(body), { status: ok ? 200 : 400 });
}

const PROFILE: GoogleProfile = {
  sub: "google-sub-123",
  email: "aisha@example.com",
  emailVerified: true,
  name: "Aisha Bello",
};

describe("Google sign-in lib", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GOOGLE_CLIENT_ID", "test-client-id.apps.googleusercontent.com");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-client-secret");
    mocks.userFindFirst.mockResolvedValue(null);
    mocks.userFindUnique.mockResolvedValue(null);
    mocks.userUpdate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "user-1",
      ...data,
    }));
    mocks.userCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      id: "user-new",
      ...data,
    }));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("isGoogleConfigured only when both credentials are set", () => {
    expect(isGoogleConfigured()).toBe(true);
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "");
    expect(isGoogleConfigured()).toBe(false);
    vi.stubEnv("GOOGLE_CLIENT_ID", "");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-client-secret");
    expect(isGoogleConfigured()).toBe(false);
  });

  it("the redirect URI is the exact callback URL", () => {
    expect(googleCallbackUrl()).toBe(
      "https://tech-genius-jamb-practice.vercel.app/api/auth/google/callback",
    );
  });

  it("buildGoogleAuthUrl asks Google for identity only, with the picker", () => {
    const state = newGoogleState();
    const url = new URL(buildGoogleAuthUrl(state));
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("client_id")).toBe(
      "test-client-id.apps.googleusercontent.com",
    );
    expect(url.searchParams.get("redirect_uri")).toBe(googleCallbackUrl());
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("scope")).toBe("openid email profile");
    expect(url.searchParams.get("state")).toBe(state);
    expect(url.searchParams.get("prompt")).toBe("select_account");
    // No extra scopes — identity only, nothing is stored.
    expect(url.searchParams.get("access_type")).toBeNull();
  });

  it("newGoogleState is random", () => {
    expect(newGoogleState()).not.toBe(newGoogleState());
    expect(newGoogleState()).toMatch(/^[0-9a-f]{64}$/);
  });

  it("statesMatch compares timing-safely and rejects length differences", () => {
    expect(statesMatch("abc123", "abc123")).toBe(true);
    expect(statesMatch("abc123", "abc124")).toBe(false);
    expect(statesMatch("abc123", "abc1234")).toBe(false);
    expect(statesMatch("", "abc123")).toBe(false);
  });

  it("isSafeNextPath only allows same-site paths", () => {
    expect(isSafeNextPath("/account")).toBe(true);
    expect(isSafeNextPath("/mock?subjects=english")).toBe(true);
    expect(isSafeNextPath("/onboarding")).toBe(true);
    expect(isSafeNextPath("https://evil.example.com")).toBe(false);
    expect(isSafeNextPath("//evil.example.com")).toBe(false);
    expect(isSafeNextPath("/\\evil.example.com")).toBe(false);
    expect(isSafeNextPath("")).toBe(false);
    expect(isSafeNextPath(undefined)).toBe(false);
  });

  it("exchangeGoogleCode returns the access token on success", async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ access_token: "ya29.token" }));
    const result = await exchangeGoogleCode("auth-code", fetchFn as typeof fetch);
    expect(result).toEqual({ ok: true, accessToken: "ya29.token" });
    const [, options] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(options.method).toBe("POST");
    const body = new URLSearchParams(options.body as string);
    expect(body.get("code")).toBe("auth-code");
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.get("redirect_uri")).toBe(googleCallbackUrl());
    expect(body.get("client_secret")).toBe("test-client-secret");
  });

  it("exchangeGoogleCode fails on a Google error, a bad body, or a network error", async () => {
    const bad = vi.fn(async () => jsonResponse({ error: "invalid_grant" }, false));
    expect(await exchangeGoogleCode("bad-code", bad as typeof fetch)).toEqual({
      ok: false,
      reason: "exchange",
    });
    const empty = vi.fn(async () => jsonResponse({}));
    expect(await exchangeGoogleCode("code", empty as typeof fetch)).toEqual({
      ok: false,
      reason: "exchange",
    });
    const down = vi.fn(async () => {
      throw new Error("network down");
    });
    expect(await exchangeGoogleCode("code", down as typeof fetch)).toEqual({
      ok: false,
      reason: "exchange",
    });
  });

  it("exchangeGoogleCode fails when Google is not configured", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "");
    const fetchFn = vi.fn(async () => jsonResponse({ access_token: "ya29.token" }));
    expect(await exchangeGoogleCode("code", fetchFn as typeof fetch)).toEqual({
      ok: false,
      reason: "exchange",
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("fetchGoogleUserinfo returns the verified profile", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({
        sub: "google-sub-123",
        email: "Aisha@Example.com",
        email_verified: true,
        name: "Aisha Bello",
      }),
    );
    const result = await fetchGoogleUserinfo("ya29.token", fetchFn as typeof fetch);
    expect(result).toEqual({ ok: true, profile: PROFILE });
    const [, options] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect((options.headers as Record<string, string>).Authorization).toBe("Bearer ya29.token");
  });

  it("fetchGoogleUserinfo reports an unverified email instead of hiding it", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({ sub: "google-sub-123", email: "aisha@example.com", email_verified: false }),
    );
    const result = await fetchGoogleUserinfo("ya29.token", fetchFn as typeof fetch);
    expect(result).toEqual({
      ok: true,
      profile: { ...PROFILE, name: "", emailVerified: false },
    });
    expect(result.ok && result.profile.emailVerified).toBe(false);
  });

  it("fetchGoogleUserinfo refuses a response without an id or an email", async () => {
    const noSub = vi.fn(async () => jsonResponse({ email: "aisha@example.com" }));
    expect(await fetchGoogleUserinfo("t", noSub as typeof fetch)).toEqual({
      ok: false,
      reason: "userinfo",
    });
    const noEmail = vi.fn(async () => jsonResponse({ sub: "google-sub-123" }));
    expect(await fetchGoogleUserinfo("t", noEmail as typeof fetch)).toEqual({
      ok: false,
      reason: "userinfo",
    });
    const down = vi.fn(async () => jsonResponse({}, false));
    expect(await fetchGoogleUserinfo("t", down as typeof fetch)).toEqual({
      ok: false,
      reason: "userinfo",
    });
  });

  it("resolveGoogleAccount signs in an existing Google-linked account", async () => {
    mocks.userFindFirst.mockResolvedValue({ id: "user-1", course: "Medicine" });
    const result = await resolveGoogleAccount(PROFILE);
    expect(result).toEqual({ userId: "user-1", isNew: false, needsOnboarding: false });
    expect(mocks.userFindUnique).not.toHaveBeenCalled();
    expect(mocks.userUpdate).not.toHaveBeenCalled();
    expect(mocks.userCreate).not.toHaveBeenCalled();
  });

  it("resolveGoogleAccount links a Google id to the same email's password account", async () => {
    mocks.userFindUnique.mockResolvedValue({
      id: "user-1",
      email: "aisha@example.com",
      passwordHash: "scrypt$abc$def",
      emailVerified: false,
      course: null,
    });
    const result = await resolveGoogleAccount(PROFILE);
    expect(result).toEqual({ userId: "user-1", isNew: false, needsOnboarding: true });
    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { googleId: "google-sub-123", emailVerified: true },
    });
    expect(mocks.userCreate).not.toHaveBeenCalled();
  });

  it("resolveGoogleAccount creates a verified, password-less account for a new email", async () => {
    const result = await resolveGoogleAccount(PROFILE);
    expect(result).toEqual({ userId: "user-new", isNew: true, needsOnboarding: true });
    expect(mocks.userCreate).toHaveBeenCalledWith({
      data: {
        name: "Aisha Bello",
        email: "aisha@example.com",
        passwordHash: null,
        googleId: "google-sub-123",
        emailVerified: true,
      },
    });
  });

  it("resolveGoogleAccount falls back to the email's local part when Google sends no name", async () => {
    await resolveGoogleAccount({ ...PROFILE, name: "" });
    expect(mocks.userCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ name: "aisha" }),
    });
  });

  it("the state cookie name is the one the routes use", () => {
    expect(GOOGLE_STATE_COOKIE).toBe("tg-jamb-google-state");
  });
});
