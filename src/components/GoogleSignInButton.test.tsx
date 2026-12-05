// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import GoogleSignInButton from "./GoogleSignInButton";
import { GOOGLE_APP_FLOW_STORAGE_KEY } from "@/lib/googleAppPkce";

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  nextParam: null as string | null,
  routerPush: vi.fn(),
  pathname: "/signin",
  browserOpen: vi.fn(),
  appAddListener: vi.fn(),
  appRemove: vi.fn(),
  navigateToAppFinish: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => ({
    get: (name: string) => (name === "next" ? mocks.nextParam : null),
  }),
  useRouter: () => ({ push: mocks.routerPush }),
  usePathname: () => mocks.pathname,
}));

// The finish step navigates the real WebView (window.location),
// which jsdom cannot stub — so the navigation is mocked at the
// helper, exactly like the callback tests mock createSession.
vi.mock("@/lib/googleAppPkce", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/googleAppPkce")>()),
  navigateToAppFinish: mocks.navigateToAppFinish,
}));

// No existing user-agent stub pattern in this repo: jsdom lets us
// replace navigator.userAgent on the instance (it is a prototype
// getter), and we restore it after every test.
const originalUserAgent = window.navigator.userAgent;

function setUserAgent(value: string) {
  Object.defineProperty(window.navigator, "userAgent", { value, configurable: true });
}

function setCapacitor() {
  (window as Window & { Capacitor?: unknown }).Capacitor = {};
}

type AppUrlOpenHandler = (data: { url: string }) => void;

let capturedAppUrlOpen: AppUrlOpenHandler | null = null;

function setCapacitorPlugins() {
  capturedAppUrlOpen = null;
  mocks.appAddListener.mockImplementation(async (_event: string, handler: AppUrlOpenHandler) => {
    capturedAppUrlOpen = handler;
    return { remove: mocks.appRemove };
  });
  mocks.browserOpen.mockResolvedValue(undefined);
  (window as Window & { Capacitor?: unknown }).Capacitor = {
    Plugins: {
      Browser: { open: mocks.browserOpen },
      App: { addListener: mocks.appAddListener },
    },
  };
}

const CAPACITOR_USER_AGENT =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 Capacitor";
const ELECTRON_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Electron/28.0.0";

describe("GoogleSignInButton", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mocks.nextParam = null;
    mocks.pathname = "/signin";
    sessionStorage.clear();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    setUserAgent(originalUserAgent);
    delete (window as Window & { Capacitor?: unknown }).Capacitor;
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  async function render() {
    await act(async () => {
      root.render(<GoogleSignInButton />);
    });
  }

  async function clickButton() {
    const button = container.querySelector("button");
    expect(button).not.toBeNull();
    await act(async () => {
      button?.click();
    });
    // Let the async start flow (fetch + Browser.open) settle.
    await act(async () => {});
    await vi.waitFor(() => expect(mocks.browserOpen).toHaveBeenCalled());
  }

  function storedFlow(): { state: string; codeVerifier: string } {
    const raw = sessionStorage.getItem(GOOGLE_APP_FLOW_STORAGE_KEY);
    expect(raw).not.toBeNull();
    return JSON.parse(raw as string) as { state: string; codeVerifier: string };
  }

  it("links to the Google start route, separate from the email form", async () => {
    await render();
    const link = container.querySelector("a");
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href")).toBe("/api/auth/google");
    expect(link?.textContent).toContain("Continue with Google");
  });

  it("carries the return path so the student lands where they were headed", async () => {
    mocks.nextParam = "/mock";
    await render();
    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toBe("/api/auth/google?next=%2Fmock");
  });

  it("in a normal browser renders a plain link with no target and no note", async () => {
    await render();
    const link = container.querySelector("a");
    expect(link?.getAttribute("target")).toBeNull();
    expect(link?.getAttribute("rel")).toBeNull();
    expect(container.textContent).not.toContain("Opens in your browser");
  });

  it("in the Capacitor app (user agent) opens in the system browser and says so", async () => {
    setUserAgent(CAPACITOR_USER_AGENT);
    await render();
    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toBe("/api/auth/google");
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(container.textContent).toContain("Opens in your browser to finish signing in.");
  });

  it("in the Capacitor app (window.Capacitor) opens in the system browser and says so", async () => {
    setCapacitor();
    await render();
    const link = container.querySelector("a");
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(container.textContent).toContain("Opens in your browser to finish signing in.");
  });

  it("on desktop (Electron user agent) keeps the plain link — desktop is untouched", async () => {
    setUserAgent(ELECTRON_USER_AGENT);
    await render();
    const link = container.querySelector("a");
    expect(link?.getAttribute("target")).toBeNull();
    expect(link?.getAttribute("rel")).toBeNull();
    expect(container.textContent).not.toContain("Opens in your browser");
  });

  describe("native PKCE flow (Capacitor Browser + App plugins)", () => {
    const AUTH_URL =
      "https://accounts.google.com/o/oauth2/v2/auth?client_id=test&state=x";

    beforeEach(() => {
      setUserAgent(CAPACITOR_USER_AGENT);
      setCapacitorPlugins();
    });

    it("renders a button (not a link) when the native plugins are present", async () => {
      await render();
      expect(container.querySelector("a")).toBeNull();
      const button = container.querySelector("button");
      expect(button).not.toBeNull();
      expect(button?.textContent).toContain("Continue with Google");
      expect(container.textContent).toContain("Opens in your browser to finish signing in.");
      expect(mocks.appAddListener).toHaveBeenCalledWith("appUrlOpen", expect.any(Function));
    });

    it("starts the PKCE flow: app-start with state + challenge, then opens Google in the browser", async () => {
      const fetchSpy = vi.fn(async () =>
        new Response(JSON.stringify({ authUrl: AUTH_URL }), { status: 200 }),
      );
      vi.stubGlobal("fetch", fetchSpy);
      await render();
      await clickButton();
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/auth/google/app-start",
        expect.objectContaining({ method: "POST" }),
      );
      const [, options] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
      const body = JSON.parse(options.body as string) as {
        state: string;
        codeChallenge: string;
      };
      expect(body.state).toMatch(/^[0-9a-f]{64}$/);
      expect(body.codeChallenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
      // The challenge is the S256 of the verifier the button kept.
      const { codeVerifier } = storedFlow();
      expect(body.state).toBe(storedFlow().state);
      const expectedChallenge = createHash("sha256")
        .update(codeVerifier, "ascii")
        .digest("base64url");
      expect(body.codeChallenge).toBe(expectedChallenge);
      expect(mocks.browserOpen).toHaveBeenCalledWith({ url: AUTH_URL });
    });

    it("finishes the flow on the deep link: exchange, then navigate to app-finish", async () => {
      const fetchSpy = vi.fn(async (url: string | URL | Request) => {
        if (String(url).includes("app-start")) {
          return new Response(JSON.stringify({ authUrl: AUTH_URL }), { status: 200 });
        }
        if (String(url).includes("app-exchange")) {
          return new Response(JSON.stringify({ handoffToken: "h".repeat(64) }), {
            status: 200,
          });
        }
        throw new Error(`unexpected fetch: ${String(url)}`);
      });
      vi.stubGlobal("fetch", fetchSpy);
      await render();
      await clickButton();
      const { state, codeVerifier } = storedFlow();
      expect(capturedAppUrlOpen).not.toBeNull();
      await act(async () => {
        capturedAppUrlOpen?.({
          url: `com.techgenius.jambpractice://auth/google?code=auth-code&state=${state}`,
        });
      });
      await vi.waitFor(() =>
        expect(fetchSpy).toHaveBeenCalledWith(
          "/api/auth/google/app-exchange",
          expect.objectContaining({ method: "POST" }),
        ),
      );
      const exchangeCall = fetchSpy.mock.calls.find(([url]) =>
        String(url).includes("app-exchange"),
      ) as unknown as [string, RequestInit];
      const exchangeBody = JSON.parse(exchangeCall[1].body as string) as Record<string, string>;
      expect(exchangeBody).toEqual({ code: "auth-code", state, codeVerifier });
      await vi.waitFor(() =>
        expect(mocks.navigateToAppFinish).toHaveBeenCalledWith("h".repeat(64)),
      );
      expect(sessionStorage.getItem(GOOGLE_APP_FLOW_STORAGE_KEY)).toBeNull();
    });

    it("shows the cancelled error when Google reports access_denied, and stops", async () => {
      const fetchSpy = vi.fn(async () =>
        new Response(JSON.stringify({ authUrl: AUTH_URL }), { status: 200 }),
      );
      vi.stubGlobal("fetch", fetchSpy);
      await render();
      await clickButton();
      const { state } = storedFlow();
      await act(async () => {
        capturedAppUrlOpen?.({
          url: `com.techgenius.jambpractice://auth/google?error=access_denied&state=${state}`,
        });
      });
      expect(mocks.routerPush).toHaveBeenCalledWith("/signin?error=google-cancelled");
      expect(fetchSpy).not.toHaveBeenCalledWith(
        "/api/auth/google/app-exchange",
        expect.anything(),
      );
      expect(mocks.navigateToAppFinish).not.toHaveBeenCalled();
    });

    it("ignores a deep link whose state does not match the stored flow", async () => {
      const fetchSpy = vi.fn(async () =>
        new Response(JSON.stringify({ authUrl: AUTH_URL }), { status: 200 }),
      );
      vi.stubGlobal("fetch", fetchSpy);
      await render();
      await clickButton();
      await act(async () => {
        capturedAppUrlOpen?.({
          url: `com.techgenius.jambpractice://auth/google?code=auth-code&state=${"f".repeat(64)}`,
        });
      });
      expect(fetchSpy).not.toHaveBeenCalledWith(
        "/api/auth/google/app-exchange",
        expect.anything(),
      );
      expect(mocks.navigateToAppFinish).not.toHaveBeenCalled();
      expect(mocks.routerPush).not.toHaveBeenCalled();
    });

    it("ignores a deep link when no flow was started", async () => {
      await render();
      await act(async () => {
        capturedAppUrlOpen?.({
          url: `com.techgenius.jambpractice://auth/google?code=auth-code&state=${"f".repeat(64)}`,
        });
      });
      expect(mocks.routerPush).not.toHaveBeenCalled();
      expect(mocks.navigateToAppFinish).not.toHaveBeenCalled();
    });

    it("shows the failure error when app-start refuses", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response(JSON.stringify({ error: "google-unavailable" }), { status: 503 })),
      );
      await render();
      await act(async () => {
        container.querySelector("button")?.click();
      });
      await vi.waitFor(() =>
        expect(mocks.routerPush).toHaveBeenCalledWith("/signin?error=google-failed"),
      );
      expect(mocks.browserOpen).not.toHaveBeenCalled();
    });

    it("shows the failure error when app-exchange refuses", async () => {
      const fetchSpy = vi.fn(async (url: string | URL | Request) => {
        if (String(url).includes("app-start")) {
          return new Response(JSON.stringify({ authUrl: AUTH_URL }), { status: 200 });
        }
        return new Response(JSON.stringify({ error: "invalid-flow" }), { status: 400 });
      });
      vi.stubGlobal("fetch", fetchSpy);
      await render();
      await clickButton();
      const { state } = storedFlow();
      await act(async () => {
        capturedAppUrlOpen?.({
          url: `com.techgenius.jambpractice://auth/google?code=auth-code&state=${state}`,
        });
      });
      await vi.waitFor(() =>
        expect(mocks.routerPush).toHaveBeenCalledWith("/signin?error=google-failed"),
      );
      expect(mocks.navigateToAppFinish).not.toHaveBeenCalled();
    });
  });

  describe("native plugins absent → PR #4 fallback", () => {
    it("falls back to _blank when Capacitor has no Plugins", async () => {
      setUserAgent(CAPACITOR_USER_AGENT);
      (window as Window & { Capacitor?: unknown }).Capacitor = {};
      await render();
      const link = container.querySelector("a");
      expect(link?.getAttribute("target")).toBe("_blank");
      expect(container.querySelector("button")).toBeNull();
    });

    it("falls back to _blank when the App plugin is missing", async () => {
      setUserAgent(CAPACITOR_USER_AGENT);
      (window as Window & { Capacitor?: unknown }).Capacitor = {
        Plugins: { Browser: { open: mocks.browserOpen } },
      };
      await render();
      const link = container.querySelector("a");
      expect(link?.getAttribute("target")).toBe("_blank");
      expect(container.querySelector("button")).toBeNull();
    });
  });
});
