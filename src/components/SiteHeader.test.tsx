// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import SiteHeader from "./SiteHeader";
import { setExamActive } from "@/lib/examLock";

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("SiteHeader", () => {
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
      root.render(<SiteHeader signedIn={true} />);
    });
  }

  it("names the practice in progress, not a mock", async () => {
    await act(async () => {
      setExamActive("practice");
    });
    await render();
    expect(container.textContent).toContain("Practice in progress");
    expect(container.textContent).not.toContain("Mock exam in progress");
  });

  it("names the mock in progress", async () => {
    await act(async () => {
      setExamActive("mock");
    });
    await render();
    expect(container.textContent).toContain("Mock exam in progress");
  });

  it("shows the normal links when no test is on", async () => {
    await render();
    expect(container.querySelector('a[href="/mock"]')).not.toBeNull();
    expect(container.querySelector('a[href="/practice"]')).not.toBeNull();
  });

  it("renders no header link at all during a WAEC test, only the note", async () => {
    await act(async () => {
      setExamActive("waec");
    });
    await render();
    // Every top link is gone — not rendered at all, not just
    // muted: no anchor anywhere in the header, not even the
    // brand link home.
    expect(container.querySelectorAll("a").length).toBe(0);
    expect(container.textContent).not.toContain("Mock exam");
    expect(container.textContent).not.toContain("Practise by subject");
    expect(container.textContent).not.toContain("Sign in");
    expect(container.textContent).toContain("WAEC test in progress");
  });

  it("brings the header links back when the WAEC test ends", async () => {
    await act(async () => {
      setExamActive("waec");
    });
    await render();
    expect(container.querySelectorAll("a").length).toBe(0);
    await act(async () => {
      setExamActive(null);
    });
    expect(container.querySelector('a[href="/"]')).not.toBeNull();
    expect(container.querySelector('a[href="/mock"]')).not.toBeNull();
    expect(container.querySelector('a[href="/practice"]')).not.toBeNull();
    expect(container.textContent).not.toContain("WAEC test in progress");
  });

  it("keeps the JAMB rooms' muted links, not the WAEC treatment", async () => {
    await act(async () => {
      setExamActive("mock");
    });
    await render();
    // A mock still shows its page links as muted text — the
    // WAEC "gone" treatment is for WAEC only.
    expect(container.textContent).toContain("Mock exam");
    expect(container.textContent).toContain("Mock exam in progress");
    expect(container.textContent).not.toContain("WAEC test in progress");
  });
});
