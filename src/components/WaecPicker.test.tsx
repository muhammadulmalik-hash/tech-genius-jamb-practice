// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import WaecPicker from "./WaecPicker";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("WaecPicker", () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("links each subject to its own year page, with no paper count", async () => {
    await act(async () => {
      root.render(
        <WaecPicker
          subjects={[
            { slug: "english", name: "English Language" },
            { slug: "mathematics", name: "Mathematics" },
          ]}
        />,
      );
    });
    const links = [...container.querySelectorAll('a[href^="/waec/"]')].map((a) =>
      a.getAttribute("href"),
    );
    // Subject pages only — years live on the subject's own page.
    expect(links).toEqual(["/waec/english", "/waec/mathematics"]);
    expect(container.textContent).toContain("English Language");
    expect(container.textContent).not.toMatch(/\d+ papers?/);
  });
});
