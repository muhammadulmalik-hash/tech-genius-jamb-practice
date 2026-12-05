import { describe, expect, it, vi } from "vitest";
import {
  GOOGLE_APP_FLOW_STORAGE_KEY,
  GOOGLE_APP_SCHEME,
  base64UrlEncode,
  deriveCodeChallenge,
  newAppState,
  newCodeVerifier,
  supportsAppPkce,
} from "./googleAppPkce";

// The server helper is imported only to cross-check the client
// computation — the database client behind it is stubbed out.
vi.mock("@/lib/prisma", () => ({ prisma: null }));

describe("Native-app PKCE helpers (client)", () => {
  // RFC 7636 Appendix B test vector.
  const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

  it("the deep-link scheme and storage key match the server's", () => {
    expect(GOOGLE_APP_SCHEME).toBe("com.techgenius.jambpractice");
    expect(GOOGLE_APP_FLOW_STORAGE_KEY).toBe("tg-jamb-google-app-flow");
  });

  it("supportsAppPkce is true where Web Crypto exists", () => {
    expect(supportsAppPkce()).toBe(true);
  });

  it("base64UrlEncode uses the URL-safe alphabet without padding", () => {
    // 0xfb 0xef 0xff -> "++//" in base64, "--__" in base64url.
    expect(base64UrlEncode(new Uint8Array([0xfb, 0xef, 0xff]))).toBe("--__");
    expect(base64UrlEncode(new Uint8Array([0x00]))).toBe("AA");
  });

  it("newCodeVerifier is a random 43-character base64url string", () => {
    const verifier = newCodeVerifier();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newCodeVerifier()).not.toBe(verifier);
  });

  it("newAppState is a random 64-character hex string", () => {
    const state = newAppState();
    expect(state).toMatch(/^[0-9a-f]{64}$/);
    expect(newAppState()).not.toBe(state);
  });

  it("deriveCodeChallenge matches the RFC 7636 vector", async () => {
    await expect(deriveCodeChallenge(VERIFIER)).resolves.toBe(CHALLENGE);
  });

  it("deriveCodeChallenge agrees with the server's challenge for a fresh verifier", async () => {
    const verifier = newCodeVerifier();
    const challenge = await deriveCodeChallenge(verifier);
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // The server helper is the same computation (node:crypto).
    const { pkceCodeChallenge } = await import("./googleAuth");
    expect(pkceCodeChallenge(verifier)).toBe(challenge);
  });
});
