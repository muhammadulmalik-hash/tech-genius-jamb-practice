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
});
