import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { GET } from "./route";
import { GOOGLE_STATE_COOKIE } from "@/lib/googleAuth";

vi.mock("@/lib/prisma", () => ({
  prisma: {},
}));

function get(url: string) {
  return GET(new Request(url));
}

describe("GET /api/auth/google", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GOOGLE_CLIENT_ID", "test-client-id.apps.googleusercontent.com");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-client-secret");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("redirects to Google's account picker with a state cookie", async () => {
    const res = await get("https://example.com/api/auth/google?next=/mock");
    expect(res.status).toBe(307);
    const location = new URL(res.headers.get("location") ?? "");
    expect(location.origin + location.pathname).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth",
    );
    expect(location.searchParams.get("client_id")).toBe(
      "test-client-id.apps.googleusercontent.com",
    );
    expect(location.searchParams.get("prompt")).toBe("select_account");
    const state = location.searchParams.get("state");
    expect(state).toMatch(/^[0-9a-f]{64}$/);
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`${GOOGLE_STATE_COOKIE}=${state}`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Path=/api/auth/google/callback");
    expect(setCookie).toContain("tg-jamb-google-next=%2Fmock");
  });

  it("does not store a return path that leaves the site", async () => {
    const res = await get("https://example.com/api/auth/google?next=https://evil.example.com");
    expect(res.status).toBe(307);
    expect(res.headers.get("set-cookie") ?? "").not.toContain("tg-jamb-google-next");
  });

  it("sends the student back to sign-in when Google is not set up", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "");
    const res = await get("https://example.com/api/auth/google");
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "https://example.com/signin?error=google-unavailable",
    );
  });
});
