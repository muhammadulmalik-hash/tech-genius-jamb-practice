// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import ClearSessionsButton from "./ClearSessionsButton";

const refreshMock = vi.fn();
const fetchMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: refreshMock, push: vi.fn() }),
}));

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("ClearSessionsButton", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    refreshMock.mockClear();
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true });
    (globalThis as { fetch?: unknown }).fetch = fetchMock;
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  async function render() {
    await act(async () => {
      root.render(<ClearSessionsButton />);
    });
  }

  async function click(el: Element) {
    await act(async () => {
      el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
  }

  function button(label: string) {
    const found = [...container.querySelectorAll("button")].find((b) => b.textContent === label);
    expect(found).toBeDefined();
    return found as HTMLButtonElement;
  }

  it("asks first, and only deletes on the second tap", async () => {
    await render();
    expect(container.textContent).toContain("Clear history");
    expect(container.textContent).not.toContain("Yes, delete all");

    await click(button("Clear history"));
    expect(container.textContent).toContain("Delete all your saved sessions?");
    expect(fetchMock).not.toHaveBeenCalled();

    await click(button("Yes, delete all"));
    expect(fetchMock).toHaveBeenCalledWith("/api/attempts", { method: "DELETE" });
    expect(refreshMock).toHaveBeenCalled();
    expect(container.textContent).toContain("Clear history");
  });

  it("cancels without deleting", async () => {
    await render();
    await click(button("Clear history"));
    await click(button("Cancel"));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Clear history");
    expect(container.textContent).not.toContain("Yes, delete all");
  });

  it("shows a plain message when the delete fails", async () => {
    fetchMock.mockResolvedValue({ ok: false });
    await render();
    await click(button("Clear history"));
    await click(button("Yes, delete all"));
    expect(refreshMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Could not clear your history");
  });
});
