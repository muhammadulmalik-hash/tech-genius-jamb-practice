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

  it("names the practice in progress, not a mock, and hides every link", async () => {
    await act(async () => {
      setExamActive("practice");
    });
    await render();
    expect(container.textContent).toContain("Practice in progress");
    expect(container.textContent).not.toContain("Mock exam in progress");
    expect(container.querySelector("a")).toBeNull();
    expect(container.querySelector("nav")).toBeNull();
  });

  it("names the mock in progress and hides every link", async () => {
    await act(async () => {
      setExamActive("mock");
    });
    await render();
    expect(container.textContent).toContain("Mock exam in progress");
    expect(container.querySelector("a")).toBeNull();
    expect(container.querySelector("nav")).toBeNull();
  });

  it("shows the normal links when no test is on", async () => {
    await render();
    expect(container.querySelector('a[href="/mock"]')).not.toBeNull();
    expect(container.querySelector('a[href="/practice"]')).not.toBeNull();
    const waec = container.querySelector('a[href="/waec"]');
    expect(waec).not.toBeNull();
    expect(waec?.textContent).toContain("WAEC/GCE");
  });

  it("shows the WAEC/GCE link signed out too", async () => {
    await act(async () => {
      root.render(<SiteHeader signedIn={false} />);
    });
    expect(container.querySelector('a[href="/waec"]')).not.toBeNull();
    expect(container.querySelector('a[href="/signin"]')).not.toBeNull();
  });

  it("brings the links back when the test ends", async () => {
    await act(async () => {
      setExamActive("mock");
    });
    await render();
    expect(container.querySelector("a")).toBeNull();

    await act(async () => {
      setExamActive(null);
    });
    expect(container.querySelector('a[href="/mock"]')).not.toBeNull();
    expect(container.querySelector('a[href="/practice"]')).not.toBeNull();
  });

  it("names the WAEC test in progress and hides every link", async () => {
    await act(async () => {
      setExamActive("waec");
    });
    await render();
    expect(container.textContent).toContain("WAEC test in progress");
    expect(container.textContent).not.toContain("Mock exam in progress");
    expect(container.querySelector("a")).toBeNull();
    expect(container.querySelector("nav")).toBeNull();
  });

  it("brings the header links back when the WAEC test ends", async () => {
    await act(async () => {
      setExamActive("waec");
    });
    await render();
    expect(container.querySelector("a")).toBeNull();

    await act(async () => {
      setExamActive(null);
    });
    expect(container.querySelector('a[href="/"]')).not.toBeNull();
    expect(container.querySelector('a[href="/mock"]')).not.toBeNull();
    expect(container.querySelector('a[href="/practice"]')).not.toBeNull();
    expect(container.textContent).not.toContain("WAEC test in progress");
  });
});
