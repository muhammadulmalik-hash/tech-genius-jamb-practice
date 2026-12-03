// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import PracticeCountPicker from "./PracticeCountPicker";

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("PracticeCountPicker", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  async function render(initialTimed = false) {
    await act(async () => {
      root.render(
        <PracticeCountPicker
          subjectSlug="physics"
          subjectName="Physics"
          total={280}
          initialTimed={initialTimed}
        />,
      );
    });
  }

  function startLink(): HTMLAnchorElement | null {
    return container.querySelector('a[href^="/practice?subject=physics"]');
  }

  it("starts at the whole bank, with the timed minutes at 2 for every 3 questions", async () => {
    await render(true);
    const input = container.querySelector('input[type="number"]') as HTMLInputElement;
    expect(input.value).toBe("280");
    // 280 questions at 2 minutes for every 3 is 186 minutes.
    expect(container.textContent).toContain("186 minutes");
    expect(startLink()?.getAttribute("href")).toBe(
      "/practice?subject=physics&count=280&timed=1",
    );
  });

  it("minus and plus change the count and the start link follows", async () => {
    await render();
    const minus = container.querySelector('button[aria-label="One fewer question"]')!;
    const plus = container.querySelector('button[aria-label="One more question"]')!;
    const input = container.querySelector('input[type="number"]') as HTMLInputElement;

    await act(async () => {
      minus.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      minus.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(input.value).toBe("278");
    expect(startLink()?.getAttribute("href")).toBe("/practice?subject=physics&count=278");

    await act(async () => {
      plus.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(input.value).toBe("279");
  });

  it("never goes below 1 or above the total", async () => {
    await render();
    const minus = container.querySelector('button[aria-label="One fewer question"]')!;
    const slider = container.querySelector('input[type="range"]') as HTMLInputElement;
    expect(slider.getAttribute("max")).toBe("280");
    expect(minus.getAttribute("disabled")).toBeNull();

    // Type 0 straight into the number box: it clamps back to 1.
    const input = container.querySelector('input[type="number"]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      )!.set!;
      setter.call(input, "0");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(input.value).toBe("1");
  });

  it("switching to timed shows the timed start link", async () => {
    await render();
    expect(startLink()?.getAttribute("href")).toBe("/practice?subject=physics&count=280");
    const timedButton = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.startsWith("Timed"),
    )!;
    await act(async () => {
      timedButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(startLink()?.getAttribute("href")).toBe(
      "/practice?subject=physics&count=280&timed=1",
    );
  });
});
