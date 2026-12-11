// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import FooterNav from "./FooterNav";
import { setExamActive } from "@/lib/examLock";

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("FooterNav", () => {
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
      root.render(<FooterNav />);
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

  it("hides on a fresh page load when the exam room mounts first", async () => {
    // Layout order on a direct load / refresh restore: the exam
    // room (in <main>) mounts before the footer, so its effect
    // sets the flag before FooterNav subscribes. The footer must
    // still hide — this is the WAEC footer-links bug.
    function Room() {
      useEffect(() => {
        setExamActive("waec");
        return () => setExamActive(null);
      }, []);
      return <div>room</div>;
    }
    await act(async () => {
      root.render(
        <>
          <Room />
          <FooterNav />
        </>,
      );
    });
    expect(container.querySelector('a[href="/mock"]')).toBeNull();
    expect(container.querySelector("nav")).toBeNull();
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
});
