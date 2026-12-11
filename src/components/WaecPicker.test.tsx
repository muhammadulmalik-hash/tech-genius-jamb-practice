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

  it("shows subjects first, years only after picking a subject", async () => {
    await act(async () => {
      root.render(
        <WaecPicker
          subjects={[
            {
              slug: "english",
              name: "English Language",
              papers: [
                { year: 2025, totalQuestions: 79 },
                { year: 2024, totalQuestions: 80 },
              ],
            },
            {
              slug: "mathematics",
              name: "Mathematics",
              papers: [{ year: 2025, totalQuestions: 50 }],
            },
          ]}
        />,
      );
    });
    // No year links until a subject is picked.
    expect(container.querySelector('a[href^="/waec/"]')).toBeNull();
    expect(container.textContent).toContain("English Language");
    const english = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("English Language"),
    )!;
    await act(async () => english.click());
    const links = [...container.querySelectorAll('a[href^="/waec/"]')].map((a) =>
      a.getAttribute("href"),
    );
    expect(links).toEqual(["/waec/english/2025", "/waec/english/2024"]);
    expect(container.textContent).toContain("Timed or Untimed");
    // Switching subject swaps the years.
    const maths = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Mathematics"),
    )!;
    await act(async () => maths.click());
    expect(
      [...container.querySelectorAll('a[href^="/waec/"]')].map((a) => a.getAttribute("href")),
    ).toEqual(["/waec/mathematics/2025"]);
  });
});
