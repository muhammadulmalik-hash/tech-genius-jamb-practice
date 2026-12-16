// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import NewUserTips from "./NewUserTips";
import { PLATFORM_TIPS, platformTipsStorageKey } from "@/lib/platformTips";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("NewUserTips", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.clear();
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

  async function render(variant: "home" | "account" = "home", userId = "user-1") {
    await act(async () => {
      root.render(<NewUserTips userId={userId} firstName="Ada" variant={variant} />);
    });
  }

  async function click(label: string) {
    const found = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes(label),
    );
    expect(found, `button ${label}`).toBeDefined();
    await act(async () => {
      found!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
  }

  it("shows the first tip to a new student and steps through with progress", async () => {
    await render();
    expect(container.textContent).toContain("Welcome, Ada.");
    expect(container.textContent).toContain(PLATFORM_TIPS[0].title);
    expect(container.textContent).toContain(`Tip 1 of ${PLATFORM_TIPS.length}`);

    await click("Next tip");
    expect(container.textContent).toContain(PLATFORM_TIPS[1].title);
    expect(container.textContent).toContain(`Tip 2 of ${PLATFORM_TIPS.length}`);
    // Halfway progress is remembered for this account.
    expect(
      JSON.parse(window.localStorage.getItem(platformTipsStorageKey("user-1"))!),
    ).toEqual({ done: false, step: 1 });

    await click("Back");
    expect(container.textContent).toContain(PLATFORM_TIPS[0].title);
  });

  it("resumes at the remembered step on a later visit", async () => {
    window.localStorage.setItem(
      platformTipsStorageKey("user-1"),
      JSON.stringify({ done: false, step: 4 }),
    );
    await render();
    expect(container.textContent).toContain(PLATFORM_TIPS[4].title);
    expect(container.textContent).toContain(`Tip 5 of ${PLATFORM_TIPS.length}`);
  });

  it("skip dismisses for good on home, and another account still sees tips", async () => {
    await render();
    await click("Skip tips");
    expect(container.textContent).toBe("");
    expect(
      JSON.parse(window.localStorage.getItem(platformTipsStorageKey("user-1"))!),
    ).toEqual({ done: true, step: 0 });

    await render("home", "user-2");
    expect(container.textContent).toContain(PLATFORM_TIPS[0].title);
  });

  it("finishing the last tip dismisses it", async () => {
    window.localStorage.setItem(
      platformTipsStorageKey("user-1"),
      JSON.stringify({ done: false, step: PLATFORM_TIPS.length - 1 }),
    );
    await render();
    expect(container.textContent).toContain(PLATFORM_TIPS.at(-1)!.title);
    await click("Finish");
    expect(container.textContent).toBe("");
  });

  it("renders the premium card: brand header, icon, segmented progress, wrapping buttons", async () => {
    window.localStorage.setItem(
      platformTipsStorageKey("user-1"),
      JSON.stringify({ done: false, step: 2 }),
    );
    await render();
    // Brand header with the actual Tech Genius logo (not a TG
    // text badge) + per-tip icon medallion.
    expect(container.textContent).toContain("Tech Genius guide");
    const logo = container.querySelector<HTMLImageElement>(
      'img[alt="Tech Genius logo"]',
    );
    expect(logo).not.toBeNull();
    expect(decodeURIComponent(logo!.src)).toContain(
      "tech-genius-logo.jpg",
    );
    expect(logo!.className).toContain("object-contain");
    expect(container.querySelector("svg")).not.toBeNull();
    // One progress segment per tip, filled up to the current step.
    const segments = container.querySelectorAll("[data-tip-segment]");
    expect(segments).toHaveLength(PLATFORM_TIPS.length);
    expect(
      container.querySelectorAll('[data-tip-segment="filled"]'),
    ).toHaveLength(3);
    // Nothing can spill past the card edge: the card clips its
    // header art, text columns can shrink, buttons wrap.
    const section = container.querySelector("section")!;
    expect(section.className).toContain("overflow-hidden");
    const heading = container.querySelector("h2")!;
    expect(heading.className).toContain("break-words");
    const buttons = [...container.querySelectorAll("button, a")];
    expect(buttons.length).toBeGreaterThan(0);
    for (const b of buttons) {
      expect(b.className).toContain("whitespace-normal");
    }
  });

  it("My Account keeps a reopen card after dismissal and reopens from step 1", async () => {
    window.localStorage.setItem(
      platformTipsStorageKey("user-1"),
      JSON.stringify({ done: true, step: 0 }),
    );
    await render("account");
    expect(container.textContent).toContain("How this platform works");
    // Compact row only: no long explanatory paragraph.
    expect(container.textContent).not.toContain("A short guide to mock exams");
    // The reopen card carries the actual logo too.
    expect(
      container.querySelector('img[alt="Tech Genius logo"]'),
    ).not.toBeNull();
    expect(container.textContent).not.toContain(PLATFORM_TIPS[0].title);

    await click("View platform tips");
    expect(container.textContent).toContain(PLATFORM_TIPS[0].title);

    await click("Skip tips");
    expect(container.textContent).toContain("View platform tips");
  });
});
