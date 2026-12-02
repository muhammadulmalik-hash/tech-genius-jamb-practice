// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import FaqAccordion from "./FaqAccordion";
import { FAQ_ITEMS } from "@/lib/seo";

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("FaqAccordion", () => {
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

  async function render() {
    await act(async () => {
      root.render(<FaqAccordion />);
    });
  }

  it("shows every FAQ question, with the first answer visible on load", async () => {
    await render();
    for (const item of FAQ_ITEMS) {
      expect(container.textContent).toContain(item.question);
    }
    expect(container.textContent).toContain(FAQ_ITEMS[0].answer);
  });

  it("opens the first item on load and toggles items on click", async () => {
    await render();
    const buttons = container.querySelectorAll("button");
    expect(buttons.length).toBe(FAQ_ITEMS.length);
    expect(buttons[0].getAttribute("aria-expanded")).toBe("true");
    expect(buttons[1].getAttribute("aria-expanded")).toBe("false");
    expect(container.textContent).not.toContain(FAQ_ITEMS[1].answer);

    await act(async () => {
      buttons[1].dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(buttons[1].getAttribute("aria-expanded")).toBe("true");
    expect(container.textContent).toContain(FAQ_ITEMS[1].answer);
    // Opening a second item closes the first.
    expect(buttons[0].getAttribute("aria-expanded")).toBe("false");
    expect(container.textContent).not.toContain(FAQ_ITEMS[0].answer);
  });
});
