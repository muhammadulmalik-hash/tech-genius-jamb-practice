import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { POST } from "./route";
import { googleAppCallbackUrl } from "@/lib/googleAuth";

const mocks = vi.hoisted(() => ({
  flowCreate: vi.fn(),
  flowDeleteMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    googleAppAuthFlow: {
      create: mocks.flowCreate,
      deleteMany: mocks.flowDeleteMany,
    },
  },
}));

const STATE = "c".repeat(64);
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

function post(body: unknown) {
  return POST(
    new Request("https://example.com/api/auth/google/app-start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

describe("POST /api/auth/google/app-start", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GOOGLE_CLIENT_ID", "test-client-id.apps.googleusercontent.com");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-client-secret");
    mocks.flowCreate.mockResolvedValue({});
    mocks.flowDeleteMany.mockResolvedValue({ count: 0 });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("stores the pending flow and returns Google's URL with the challenge", async () => {
    const res = await post({ state: STATE, codeChallenge: CHALLENGE, next: "/mock" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { authUrl: string };
    const url = new URL(body.authUrl);
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("state")).toBe(STATE);
    expect(url.searchParams.get("code_challenge")).toBe(CHALLENGE);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("redirect_uri")).toBe(googleAppCallbackUrl());
    expect(mocks.flowCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        state: STATE,
        codeChallenge: CHALLENGE,
        next: "/mock",
      }),
    });
  });

  it("defaults the return path to /account when next is unsafe or missing", async () => {
    await post({ state: STATE, codeChallenge: CHALLENGE, next: "https://evil.example.com" });
    expect(mocks.flowCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ next: "/account" }),
    });
    await post({ state: STATE, codeChallenge: CHALLENGE });
    expect(mocks.flowCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ next: "/account" }),
    });
  });

  it("refuses a missing state, a bad challenge, or a body that is not JSON", async () => {
    expect((await post({ codeChallenge: CHALLENGE })).status).toBe(400);
    expect((await post({ state: STATE, codeChallenge: "short" })).status).toBe(400);
    expect((await post({ state: "", codeChallenge: CHALLENGE })).status).toBe(400);
    expect((await post("not json{")).status).toBe(400);
    expect(mocks.flowCreate).not.toHaveBeenCalled();
  });

  it("refuses when Google is not set up", async () => {
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "");
    const res = await post({ state: STATE, codeChallenge: CHALLENGE });
    expect(res.status).toBe(503);
    expect((await res.json()) as unknown).toEqual({ error: "google-unavailable" });
    expect(mocks.flowCreate).not.toHaveBeenCalled();
  });
});
