// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import SiteFooterNav from "./SiteFooterNav";
import { setExamActive } from "@/lib/examLock";

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("SiteFooterNav", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    setExamActive(null);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    setExamActive(null);
  });

  async function render() {
    await act(async () => {
      root.render(<SiteFooterNav />);
    });
  }

  it("shows the footer links when no test is on — the /waec picker state", async () => {
    // The picker page renders no exam room, so no flag is ever
    // set there: the footer navigation stays exactly as normal.
    await render();
    expect(container.querySelector('a[href="/mock"]')).not.toBeNull();
    expect(container.querySelector('a[href="/practice"]')).not.toBeNull();
    expect(container.querySelector('a[href="/"]')).not.toBeNull();
    expect(container.querySelector('a[href="/privacy"]')).not.toBeNull();
  });

  it("renders no footer navigation at all during a WAEC test", async () => {
    await act(async () => {
      setExamActive("waec");
    });
    await render();
    // Every bottom link is gone — not rendered at all, not just
    // muted: no nav element and no anchor anywhere.
    expect(container.querySelector("nav")).toBeNull();
    expect(container.querySelectorAll("a").length).toBe(0);
    expect(container.textContent).not.toContain("Mock exam");
    expect(container.textContent).not.toContain("Practise by subject");
    expect(container.textContent).not.toContain("Privacy");
  });

  it("brings the footer links back when the WAEC test ends", async () => {
    await act(async () => {
      setExamActive("waec");
    });
    await render();
    expect(container.querySelector("nav")).toBeNull();
    await act(async () => {
      setExamActive(null);
    });
    expect(container.querySelector('a[href="/mock"]')).not.toBeNull();
    expect(container.querySelector('a[href="/practice"]')).not.toBeNull();
    expect(container.querySelector('a[href="/"]')).not.toBeNull();
    expect(container.querySelector('a[href="/privacy"]')).not.toBeNull();
  });

  it("keeps the JAMB rooms' muted links, not the WAEC treatment", async () => {
    await act(async () => {
      setExamActive("mock");
    });
    await render();
    // A mock still shows its footer links as muted text through
    // LockedLink — the WAEC "gone" treatment is for WAEC only.
    expect(container.querySelector("nav")).not.toBeNull();
    expect(container.querySelectorAll("a").length).toBe(0);
    expect(container.textContent).toContain("Mock exam");
    expect(container.textContent).toContain("Practise by subject");
  });
});
