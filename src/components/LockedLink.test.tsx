// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import LockedLink from "./LockedLink";
import { setExamActive } from "@/lib/examLock";

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("LockedLink", () => {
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
      root.render(
        <LockedLink href="/mock" className="font-bold text-tg-blue underline">
          Take a mock exam
        </LockedLink>,
      );
    });
  }

  it("renders a link when no exam is on", async () => {
    await render();
    const link = container.querySelector("a");
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href")).toBe("/mock");
    expect(link?.textContent).toBe("Take a mock exam");
  });

  it("renders nothing, not even plain text, while an exam is on", async () => {
    await act(async () => {
      setExamActive("mock");
    });
    await render();
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toBe("");
  });

  it("hides and brings back the link as the exam starts and ends", async () => {
    await render();
    expect(container.querySelector("a")).not.toBeNull();

    await act(async () => {
      setExamActive("mock");
    });
    expect(container.querySelector("a")).toBeNull();
    expect(container.textContent).toBe("");

    await act(async () => {
      setExamActive(null);
    });
    expect(container.querySelector("a")).not.toBeNull();
  });
});
