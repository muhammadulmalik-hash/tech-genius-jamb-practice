import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { createHash } from "node:crypto";
import { POST } from "./route";
import { googleAppCallbackUrl, pkceCodeChallenge } from "@/lib/googleAuth";

const mocks = vi.hoisted(() => ({
  userFindFirst: vi.fn(),
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  userCreate: vi.fn(),
  flowFindUnique: vi.fn(),
  flowDelete: vi.fn(),
  handoffCreate: vi.fn(),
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
      delete: mocks.flowDelete,
    },
    googleAppHandoffToken: {
      create: mocks.handoffCreate,
    },
  },
}));

const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const STATE = "c".repeat(64);
const NOW = new Date();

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

function post(body: unknown) {
  return POST(
    new Request("https://example.com/api/auth/google/app-exchange", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

describe("POST /api/auth/google/app-exchange", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
    mocks.flowFindUnique.mockResolvedValue({
      id: "flow-1",
      state: STATE,
      codeChallenge: pkceCodeChallenge(VERIFIER),
      next: "/mock",
      expiresAt: new Date(NOW.getTime() + 60 * 1000),
    });
    mocks.flowDelete.mockResolvedValue({});
    mocks.handoffCreate.mockResolvedValue({});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("exchanges a fresh flow and returns a one-time handoff token", async () => {
    const res = await post({ code: "auth-code", state: STATE, codeVerifier: VERIFIER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { handoffToken: string };
    expect(body.handoffToken).toMatch(/^[0-9a-f]{64}$/);
    // Only the token's hash is stored, and the new student heads
    // to onboarding.
    expect(mocks.handoffCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "user-new",
        tokenHash: createHash("sha256").update(body.handoffToken).digest("hex"),
        destination: "/onboarding",
      }),
    });
    // The flow is consumed (deleted) as part of the exchange.
    expect(mocks.flowDelete).toHaveBeenCalledWith({ where: { id: "flow-1" } });
  });

  it("sends an existing student with a course to their stored return path", async () => {
    mocks.userFindFirst.mockResolvedValue({ id: "user-1", course: "Medicine" });
    const res = await post({ code: "auth-code", state: STATE, codeVerifier: VERIFIER });
    expect(res.status).toBe(200);
    expect(mocks.handoffCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: "user-1", destination: "/mock" }),
    });
  });

  it("exchanges the code with the verifier and the app redirect URI", async () => {
    const fetchSpy = vi.fn(tokenFetch());
    vi.stubGlobal("fetch", fetchSpy);
    await post({ code: "auth-code", state: STATE, codeVerifier: VERIFIER });
    const tokenCall = fetchSpy.mock.calls.find(([url]) =>
      String(url).includes("oauth2.googleapis.com/token"),
    ) as unknown as [string, RequestInit] | undefined;
    expect(tokenCall).toBeDefined();
    const body = new URLSearchParams(tokenCall?.[1].body as string);
    expect(body.get("code_verifier")).toBe(VERIFIER);
    expect(body.get("redirect_uri")).toBe(googleAppCallbackUrl());
  });

  it("rejects an expired flow and consumes it", async () => {
    mocks.flowFindUnique.mockResolvedValue({
      id: "flow-1",
      state: STATE,
      codeChallenge: pkceCodeChallenge(VERIFIER),
      next: "/mock",
      expiresAt: new Date(NOW.getTime() - 1000),
    });
    const res = await post({ code: "auth-code", state: STATE, codeVerifier: VERIFIER });
    expect(res.status).toBe(400);
    expect((await res.json()) as unknown).toEqual({ error: "expired-flow" });
    expect(mocks.flowDelete).toHaveBeenCalledWith({ where: { id: "flow-1" } });
    expect(mocks.handoffCreate).not.toHaveBeenCalled();
  });

  it("rejects a wrong verifier and consumes the flow", async () => {
    const res = await post({
      code: "auth-code",
      state: STATE,
      codeVerifier: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as unknown).toEqual({ error: "invalid-flow" });
    expect(mocks.flowDelete).toHaveBeenCalledWith({ where: { id: "flow-1" } });
    expect(mocks.handoffCreate).not.toHaveBeenCalled();
  });

  it("rejects a state with no pending flow", async () => {
    mocks.flowFindUnique.mockResolvedValue(null);
    const res = await post({ code: "auth-code", state: STATE, codeVerifier: VERIFIER });
    expect(res.status).toBe(400);
    expect((await res.json()) as unknown).toEqual({ error: "invalid-flow" });
    expect(mocks.handoffCreate).not.toHaveBeenCalled();
  });

  it("rejects a reused flow: the second exchange finds nothing to consume", async () => {
    const first = await post({ code: "auth-code", state: STATE, codeVerifier: VERIFIER });
    expect(first.status).toBe(200);
    // The row is gone now — a replayed exchange is refused.
    mocks.flowFindUnique.mockResolvedValue(null);
    const second = await post({ code: "auth-code", state: STATE, codeVerifier: VERIFIER });
    expect(second.status).toBe(400);
    expect((await second.json()) as unknown).toEqual({ error: "invalid-flow" });
  });

  it("refuses when Google will not exchange the code", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 })),
    );
    const res = await post({ code: "bad-code", state: STATE, codeVerifier: VERIFIER });
    expect(res.status).toBe(400);
    expect((await res.json()) as unknown).toEqual({ error: "google-failed" });
    expect(mocks.handoffCreate).not.toHaveBeenCalled();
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
    const res = await post({ code: "auth-code", state: STATE, codeVerifier: VERIFIER });
    expect(res.status).toBe(400);
    expect((await res.json()) as unknown).toEqual({ error: "google-unverified" });
    expect(mocks.handoffCreate).not.toHaveBeenCalled();
  });

  it("refuses a malformed body", async () => {
    const res = await post({ code: "auth-code", state: STATE });
    expect(res.status).toBe(400);
    expect((await res.json()) as unknown).toEqual({ error: "invalid-request" });
    expect(mocks.flowFindUnique).not.toHaveBeenCalled();
  });

  it("refuses when Google is not set up", async () => {
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "");
    const res = await post({ code: "auth-code", state: STATE, codeVerifier: VERIFIER });
    expect(res.status).toBe(503);
    expect((await res.json()) as unknown).toEqual({ error: "google-unavailable" });
  });
});
