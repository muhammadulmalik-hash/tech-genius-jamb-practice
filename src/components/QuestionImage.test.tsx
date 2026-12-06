// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import QuestionImage from "./QuestionImage";

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("QuestionImage", () => {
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

  async function render(image?: string) {
    await act(async () => {
      root.render(<QuestionImage image={image} />);
    });
  }

  it("shows the image when the question has one", async () => {
    await render("https://example.com/diagram.png");
    const img = container.querySelector("img");
    expect(img).not.toBeNull();
    expect(img?.getAttribute("src")).toBe("https://example.com/diagram.png");
    expect(img?.getAttribute("alt")).toBe("Diagram for this question");
  });

  it("renders nothing at all when the question has no image — no <img>, no container, no empty box", async () => {
    await render(undefined);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("div")).toBeNull();
    expect(container.innerHTML).toBe("");
  });

  it("renders nothing at all for an empty image string either", async () => {
    await render("");
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("div")).toBeNull();
    expect(container.innerHTML).toBe("");
  });
});
