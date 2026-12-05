import { describe, expect, it } from "vitest";
import { GET } from "./route";

const STATE = "c".repeat(64);

function get(query: string) {
  return GET(new Request(`https://example.com/api/auth/google/app-callback${query}`));
}

describe("GET /api/auth/google/app-callback", () => {
  it("redirects the code and state to the app's deep link, exchanging nothing", async () => {
    const res = await get(`?code=auth-code&state=${STATE}`);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      `com.techgenius.jambpractice://auth/google?code=auth-code&state=${STATE}`,
    );
  });

  it("carries Google's error to the app so it can dismiss gracefully", async () => {
    const res = await get(`?error=access_denied&state=${STATE}`);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      `com.techgenius.jambpractice://auth/google?error=access_denied&state=${STATE}`,
    );
  });

  it("carries a missing code to the app as a failure", async () => {
    const res = await get(`?state=${STATE}`);
    expect(res.headers.get("location")).toBe(
      `com.techgenius.jambpractice://auth/google?error=google-failed&state=${STATE}`,
    );
  });

  it("falls back to the web sign-in page when there is no state at all", async () => {
    const res = await get("?code=auth-code");
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "https://example.com/signin?error=google-state",
    );
  });
});
