import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  GOOGLE_APP_FLOW_MINUTES,
  GOOGLE_APP_SCHEME,
  GOOGLE_HANDOFF_MINUTES,
  GOOGLE_STATE_COOKIE,
  buildGoogleAuthUrl,
  consumeGoogleAppAuthFlow,
  consumeGoogleAppHandoffToken,
  createGoogleAppAuthFlow,
  exchangeGoogleCode,
  fetchGoogleUserinfo,
  googleAppAuthDeepLink,
  googleAppCallbackUrl,
  googleCallbackUrl,
  hashGoogleAppHandoffToken,
  isGoogleConfigured,
  isSafeNextPath,
  isValidCodeChallenge,
  isValidCodeVerifier,
  isValidGoogleAppState,
  issueGoogleAppHandoffToken,
  newGoogleAppHandoffToken,
  newGoogleState,
  pkceCodeChallenge,
  resolveGoogleAccount,
  statesMatch,
  verifierMatchesChallenge,
  type GoogleProfile,
} from "./googleAuth";

const mocks = vi.hoisted(() => ({
  userFindFirst: vi.fn(),
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  userCreate: vi.fn(),
  flowFindUnique: vi.fn(),
  flowCreate: vi.fn(),
  flowDelete: vi.fn(),
  flowDeleteMany: vi.fn(),
  handoffFindUnique: vi.fn(),
  handoffCreate: vi.fn(),
  handoffDelete: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findFirst: mocks.userFindFirst,
      findUnique: mocks.userFindUnique,
      update: mocks.userUpdate,
      create: mocks.userCreate,
    },
    googleAppAuthFlow: {
      findUnique: mocks.flowFindUnique,
      create: mocks.flowCreate,
      delete: mocks.flowDelete,
      deleteMany: mocks.flowDeleteMany,
    },
    googleAppHandoffToken: {
      findUnique: mocks.handoffFindUnique,
      create: mocks.handoffCreate,
      delete: mocks.handoffDelete,
    },
  },
}));

// googleAuth now imports ./auth (normaliseEmail / findUserByEmail),
// which reads cookies from next/headers — mocked here as in auth.test.ts.
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({ set: vi.fn(), get: vi.fn(), delete: vi.fn() })),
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

  it("a dotted Gmail Google profile links to the normalised password account, not a second one", async () => {
    // Google returns the account's literal email — aisha.bello@
    // gmail.com — while the password account is stored under the
    // normalised aishabello@gmail.com. Without normalising, the
    // lookup would miss and a second account would be created:
    // one inbox, two accounts, two free trials.
    mocks.userFindUnique.mockImplementation(
      async ({ where: { email } }: { where: { email: string } }) =>
        email === "aishabello@gmail.com"
          ? { id: "user-1", email: "aishabello@gmail.com", passwordHash: "scrypt$abc$def", emailVerified: true, course: null }
          : null,
    );
    const result = await resolveGoogleAccount({
      ...PROFILE,
      email: "aisha.bello@gmail.com",
    });
    expect(result).toEqual({ userId: "user-1", isNew: false, needsOnboarding: true });
    // The lookup used the normalised email, not the dotted one.
    expect(mocks.userFindUnique).toHaveBeenCalledWith({
      where: { email: "aishabello@gmail.com" },
    });
    expect(mocks.userCreate).not.toHaveBeenCalled();
  });

  it("a dotted Gmail Google profile creates the account under the normalised email", async () => {
    const result = await resolveGoogleAccount({
      ...PROFILE,
      email: "aisha.bello+school@gmail.com",
    });
    expect(result).toEqual({ userId: "user-new", isNew: true, needsOnboarding: true });
    expect(mocks.userCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ email: "aishabello@gmail.com" }),
    });
  });

  it("a Google-created account stored with a dotted email is found and migrated", async () => {
    // A Google account created before this fix is stored under
    // the dotted address. The normalised lookup misses, the raw
    // lookup finds it, and the stored email is refreshed to the
    // normalised form — so the next sign-in finds it directly.
    mocks.userFindUnique.mockImplementation(
      async ({ where: { email } }: { where: { email: string } }) =>
        email === "aisha.bello@gmail.com"
          ? { id: "user-1", email: "aisha.bello@gmail.com", passwordHash: null, emailVerified: true, course: null }
          : null,
    );
    const result = await resolveGoogleAccount({
      ...PROFILE,
      email: "aisha.bello@gmail.com",
    });
    expect(result).toEqual({ userId: "user-1", isNew: false, needsOnboarding: true });
    expect(mocks.userCreate).not.toHaveBeenCalled();
    // One update migrates the stored email to the normalised
    // form, another links the Google id.
    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { email: "aishabello@gmail.com" },
    });
    expect(mocks.userUpdate).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { googleId: "google-sub-123", emailVerified: true },
    });
  });

  it("the state cookie name is the one the routes use", () => {
    expect(GOOGLE_STATE_COOKIE).toBe("tg-jamb-google-state");
  });
});

describe("Native-app Google sign-in (PKCE + handoff)", () => {
  // RFC 7636 Appendix B test vector.
  const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
  const NOW = new Date("2026-12-05T13:00:00Z");
  const STATE = "c".repeat(64);

  beforeEach(() => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "test-client-id.apps.googleusercontent.com");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-client-secret");
    mocks.flowFindUnique.mockResolvedValue(null);
    mocks.flowCreate.mockResolvedValue({});
    mocks.flowDelete.mockResolvedValue({});
    mocks.flowDeleteMany.mockResolvedValue({ count: 0 });
    mocks.handoffFindUnique.mockResolvedValue(null);
    mocks.handoffCreate.mockResolvedValue({});
    mocks.handoffDelete.mockResolvedValue({});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("pkceCodeChallenge matches the RFC 7636 vector", () => {
    expect(pkceCodeChallenge(VERIFIER)).toBe(CHALLENGE);
  });

  it("verifierMatchesChallenge accepts the right verifier and rejects the wrong one", () => {
    expect(verifierMatchesChallenge(VERIFIER, CHALLENGE)).toBe(true);
    expect(verifierMatchesChallenge("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", CHALLENGE)).toBe(
      false,
    );
    expect(verifierMatchesChallenge(VERIFIER, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cN")).toBe(
      false,
    );
    expect(verifierMatchesChallenge(VERIFIER, "short")).toBe(false);
  });

  it("the app callback URL is the app-callback route, and the deep link uses the app scheme", () => {
    expect(googleAppCallbackUrl()).toBe(
      "https://tech-genius-jamb-practice.vercel.app/api/auth/google/app-callback",
    );
    expect(GOOGLE_APP_SCHEME).toBe("com.techgenius.jambpractice");
    expect(googleAppAuthDeepLink({ code: "auth-code", state: STATE })).toBe(
      `com.techgenius.jambpractice://auth/google?code=auth-code&state=${STATE}`,
    );
    expect(googleAppAuthDeepLink({ error: "access_denied", state: STATE })).toBe(
      `com.techgenius.jambpractice://auth/google?error=access_denied&state=${STATE}`,
    );
  });

  it("buildGoogleAuthUrl carries the PKCE challenge and the app redirect URI when asked", () => {
    const url = new URL(
      buildGoogleAuthUrl(STATE, { codeChallenge: CHALLENGE, redirectUri: googleAppCallbackUrl() }),
    );
    expect(url.searchParams.get("code_challenge")).toBe(CHALLENGE);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("redirect_uri")).toBe(googleAppCallbackUrl());
    expect(url.searchParams.get("state")).toBe(STATE);
    // The verifier itself is never in the URL.
    expect(url.toString()).not.toContain(VERIFIER);
  });

  it("buildGoogleAuthUrl without options is still the plain web URL", () => {
    const url = new URL(buildGoogleAuthUrl(STATE));
    expect(url.searchParams.get("code_challenge")).toBeNull();
    expect(url.searchParams.get("redirect_uri")).toBe(googleCallbackUrl());
  });

  it("exchangeGoogleCode sends the verifier and the app redirect URI when asked", async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ access_token: "ya29.token" }));
    const result = await exchangeGoogleCode("auth-code", fetchFn as typeof fetch, {
      codeVerifier: VERIFIER,
      redirectUri: googleAppCallbackUrl(),
    });
    expect(result).toEqual({ ok: true, accessToken: "ya29.token" });
    const [, options] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    const body = new URLSearchParams(options.body as string);
    expect(body.get("code_verifier")).toBe(VERIFIER);
    expect(body.get("redirect_uri")).toBe(googleAppCallbackUrl());
  });

  it("isValidGoogleAppState / isValidCodeChallenge / isValidCodeVerifier check shapes", () => {
    expect(isValidGoogleAppState(STATE)).toBe(true);
    expect(isValidGoogleAppState("")).toBe(false);
    expect(isValidGoogleAppState("has space")).toBe(false);
    expect(isValidGoogleAppState("x".repeat(129))).toBe(false);
    expect(isValidCodeChallenge(CHALLENGE)).toBe(true);
    expect(isValidCodeChallenge("short")).toBe(false);
    expect(isValidCodeChallenge("A".repeat(44))).toBe(false);
    expect(isValidCodeVerifier(VERIFIER)).toBe(true);
    expect(isValidCodeVerifier("short")).toBe(false);
    expect(isValidCodeVerifier("A".repeat(129))).toBe(false);
  });

  it("createGoogleAppAuthFlow stores the flow for 10 minutes", async () => {
    await createGoogleAppAuthFlow(STATE, CHALLENGE, "/mock", NOW);
    expect(mocks.flowDeleteMany).toHaveBeenCalledWith({ where: { state: STATE } });
    expect(mocks.flowCreate).toHaveBeenCalledWith({
      data: {
        state: STATE,
        codeChallenge: CHALLENGE,
        next: "/mock",
        expiresAt: new Date(NOW.getTime() + GOOGLE_APP_FLOW_MINUTES * 60 * 1000),
        createdAt: NOW,
      },
    });
  });

  it("consumeGoogleAppAuthFlow accepts a fresh flow with the right verifier, once", async () => {
    mocks.flowFindUnique.mockResolvedValue({
      id: "flow-1",
      state: STATE,
      codeChallenge: CHALLENGE,
      next: "/mock",
      expiresAt: new Date(NOW.getTime() + 60 * 1000),
    });
    const result = await consumeGoogleAppAuthFlow(STATE, VERIFIER, NOW);
    expect(result).toEqual({ ok: true, next: "/mock" });
    expect(mocks.flowDelete).toHaveBeenCalledWith({ where: { id: "flow-1" } });
  });

  it("consumeGoogleAppAuthFlow rejects a missing flow", async () => {
    expect(await consumeGoogleAppAuthFlow(STATE, VERIFIER, NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(mocks.flowDelete).not.toHaveBeenCalled();
  });

  it("consumeGoogleAppAuthFlow rejects an expired flow and deletes it", async () => {
    mocks.flowFindUnique.mockResolvedValue({
      id: "flow-1",
      state: STATE,
      codeChallenge: CHALLENGE,
      next: "/mock",
      expiresAt: new Date(NOW.getTime() - 1000),
    });
    expect(await consumeGoogleAppAuthFlow(STATE, VERIFIER, NOW)).toEqual({
      ok: false,
      reason: "expired",
    });
    expect(mocks.flowDelete).toHaveBeenCalledWith({ where: { id: "flow-1" } });
  });

  it("consumeGoogleAppAuthFlow rejects a wrong verifier and deletes the flow", async () => {
    mocks.flowFindUnique.mockResolvedValue({
      id: "flow-1",
      state: STATE,
      codeChallenge: CHALLENGE,
      next: "/mock",
      expiresAt: new Date(NOW.getTime() + 60 * 1000),
    });
    expect(
      await consumeGoogleAppAuthFlow(
        STATE,
        "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        NOW,
      ),
    ).toEqual({ ok: false, reason: "invalid" });
    expect(mocks.flowDelete).toHaveBeenCalledWith({ where: { id: "flow-1" } });
  });

  it("newGoogleAppHandoffToken is random hex and its hash is the stored SHA-256", async () => {
    expect(newGoogleAppHandoffToken()).toMatch(/^[0-9a-f]{64}$/);
    expect(newGoogleAppHandoffToken()).not.toBe(newGoogleAppHandoffToken());
    const { createHash } = await import("node:crypto");
    expect(hashGoogleAppHandoffToken("abc")).toBe(
      createHash("sha256").update("abc").digest("hex"),
    );
  });

  it("issueGoogleAppHandoffToken stores only the hash, for 5 minutes", async () => {
    const token = await issueGoogleAppHandoffToken("user-1", "/account", NOW);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(mocks.handoffCreate).toHaveBeenCalledWith({
      data: {
        userId: "user-1",
        tokenHash: hashGoogleAppHandoffToken(token),
        destination: "/account",
        expiresAt: new Date(NOW.getTime() + GOOGLE_HANDOFF_MINUTES * 60 * 1000),
        createdAt: NOW,
      },
    });
  });

  it("consumeGoogleAppHandoffToken accepts a fresh token, once", async () => {
    const token = newGoogleAppHandoffToken();
    mocks.handoffFindUnique.mockResolvedValue({
      id: "handoff-1",
      userId: "user-1",
      tokenHash: hashGoogleAppHandoffToken(token),
      destination: "/mock",
      expiresAt: new Date(NOW.getTime() + 60 * 1000),
    });
    const result = await consumeGoogleAppHandoffToken(token, NOW);
    expect(result).toEqual({ ok: true, userId: "user-1", destination: "/mock" });
    expect(mocks.handoffFindUnique).toHaveBeenCalledWith({
      where: { tokenHash: hashGoogleAppHandoffToken(token) },
    });
    expect(mocks.handoffDelete).toHaveBeenCalledWith({ where: { id: "handoff-1" } });
  });

  it("consumeGoogleAppHandoffToken rejects an unknown or expired token", async () => {
    expect(await consumeGoogleAppHandoffToken("nope", NOW)).toEqual({
      ok: false,
      reason: "invalid",
    });
    mocks.handoffFindUnique.mockResolvedValue({
      id: "handoff-1",
      userId: "user-1",
      tokenHash: "deadbeef",
      destination: "/account",
      expiresAt: new Date(NOW.getTime() - 1000),
    });
    expect(await consumeGoogleAppHandoffToken("stale", NOW)).toEqual({
      ok: false,
      reason: "expired",
    });
    expect(mocks.handoffDelete).toHaveBeenCalledWith({ where: { id: "handoff-1" } });
  });
});
