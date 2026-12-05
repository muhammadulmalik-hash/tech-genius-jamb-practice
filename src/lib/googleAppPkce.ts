/**
 * PKCE for native-app Google sign-in — CLIENT ONLY.
 *
 * The Android app generates a random code_verifier, derives its
 * S256 code_challenge here, and sends only the challenge to the
 * server (app-start). The verifier itself never leaves the app
 * until app-exchange, where the server checks it against the
 * stored challenge. No node imports: this runs in the WebView,
 * so the digest goes through Web Crypto (crypto.subtle).
 *
 * crypto.subtle is missing in an insecure context or a very old
 * WebView — supportsAppPkce reports that, and the button falls
 * back to the plain _blank flow instead of crashing.
 */

/** sessionStorage key for the pending flow: state + verifier,
 * kept only until the deep link comes back. */
export const GOOGLE_APP_FLOW_STORAGE_KEY = "tg-jamb-google-app-flow";

/** The Android app's deep-link scheme — must match
 * GOOGLE_APP_SCHEME in src/lib/googleAuth.ts, which builds the
 * link the server redirects Google's callback to. */
export const GOOGLE_APP_SCHEME = "com.techgenius.jambpractice";

/** True only when the Web Crypto needed for PKCE is available. */
export function supportsAppPkce(): boolean {
  const cryptoObject = globalThis.crypto;
  if (!cryptoObject) return false;
  return (
    typeof cryptoObject.subtle !== "undefined" &&
    typeof cryptoObject.getRandomValues === "function"
  );
}

/** base64url without padding, from raw bytes. */
export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/**
 * A fresh code_verifier: 32 random bytes, base64url-encoded —
 * 43 characters, inside the 43–128 range PKCE requires.
 */
export function newCodeVerifier(): string {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

/** A fresh state token: 32 random bytes as 64 hex characters,
 * the same shape as the server's newGoogleState. */
export function newAppState(): string {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * The S256 code challenge for a verifier: SHA-256 of the ASCII
 * verifier, base64url-encoded (RFC 7636 §4.2). Throws when
 * Web Crypto is missing — the caller checks supportsAppPkce
 * first, so this never runs live without it.
 */
export async function deriveCodeChallenge(verifier: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Web Crypto (subtle) is not available in this browser.");
  }
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64UrlEncode(new Uint8Array(digest));
}

/**
 * Finish the sign-in inside the app's WebView: a full navigation
 * to app-finish (not a client-side route change), so the session
 * cookie app-finish sets on its redirect lands in this WebView.
 */
export function navigateToAppFinish(handoffToken: string): void {
  // Deliberate full navigation, not router.push: app-finish is an
  // API route, and only a real navigation lands the session
  // cookie its redirect sets.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign(
    `/api/auth/google/app-finish?token=${encodeURIComponent(handoffToken)}`,
  );
}
