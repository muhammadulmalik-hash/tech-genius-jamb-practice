// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import GoogleSignInButton from "./GoogleSignInButton";

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  nextParam: null as string | null,
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => ({
    get: (name: string) => (name === "next" ? mocks.nextParam : null),
  }),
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
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    setUserAgent(originalUserAgent);
    delete (window as Window & { Capacitor?: unknown }).Capacitor;
  });

  async function render() {
    await act(async () => {
      root.render(<GoogleSignInButton />);
    });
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
});
