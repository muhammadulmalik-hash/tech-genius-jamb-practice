// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import SiteFooterNav from "./SiteFooterNav";
import { setExamActive } from "@/lib/examLock";

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("SiteFooterNav (FooterNav compatibility path)", () => {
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

  it("shows the footer links when no test is on", async () => {
    await render();
    expect(container.querySelector('a[href="/mock"]')).not.toBeNull();
    expect(container.querySelector('a[href="/practice"]')).not.toBeNull();
    expect(container.querySelector('a[href="/"]')).not.toBeNull();
    expect(container.querySelector('a[href="/privacy"]')).not.toBeNull();
  });

  it("renders nothing at all while a test is on", async () => {
    await act(async () => {
      setExamActive("mock");
    });
    await render();
    expect(container.querySelector("nav")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toBe("");
  });

  it("brings the links back when the test ends", async () => {
    await render();
    expect(container.querySelector('a[href="/mock"]')).not.toBeNull();

    await act(async () => {
      setExamActive("practice");
    });
    expect(container.querySelector("a")).toBeNull();

    await act(async () => {
      setExamActive(null);
    });
    expect(container.querySelector('a[href="/mock"]')).not.toBeNull();
    expect(container.querySelector('a[href="/privacy"]')).not.toBeNull();
  });

  it("renders nothing at all while a WAEC test is on", async () => {
    await act(async () => {
      setExamActive("waec");
    });
    await render();
    expect(container.querySelector("nav")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toBe("");
  });
});
