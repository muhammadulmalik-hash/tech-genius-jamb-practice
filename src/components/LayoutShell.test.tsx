// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const mocks = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => mocks.pathname }));

import LayoutShell, { isChatroomPath, mainClassName } from "./LayoutShell";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("LayoutShell", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => { root.unmount(); });
    container.remove();
  });

  async function render(pathname: string) {
    mocks.pathname = pathname;
    await act(async () => {
      root.render(<LayoutShell><p>Page body</p></LayoutShell>);
    });
  }

  it("shows the site footer on normal pages", async () => {
    await render("/");
    expect(container.querySelector("footer")).not.toBeNull();
    expect(container.textContent).toContain("Technology. Innovation. Excellence.");
    expect(container.querySelector("main")?.className).toContain("max-w-6xl");
  });

  it("removes the footer only on the chatroom and widens main", async () => {
    await render("/chatroom");
    expect(container.querySelector("footer")).toBeNull();
    expect(container.textContent).toContain("Page body");
    const main = container.querySelector("main");
    expect(main?.className).toContain("max-w-5xl");
    expect(main?.className).toContain("flex-col");
    expect(main?.className).toContain("min-h-0");
  });

  it("keeps the footer on pages that merely start with chatroom", async () => {
    await render("/chatroom-rules");
    expect(container.querySelector("footer")).not.toBeNull();
  });

  it("classifies paths exactly", () => {
    expect(isChatroomPath("/chatroom")).toBe(true);
    expect(isChatroomPath("/")).toBe(false);
    expect(isChatroomPath(null)).toBe(false);
    expect(mainClassName(null)).toContain("max-w-6xl");
  });
});
