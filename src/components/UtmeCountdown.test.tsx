// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import UtmeCountdown from "./UtmeCountdown";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("UtmeCountdown", () => {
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
    vi.restoreAllMocks();
  });

  async function render(nowIso: string) {
    await act(async () => {
      root.render(<UtmeCountdown nowIso={nowIso} />);
    });
  }

  it("shows days to UTME, the window, mock date and pace strip", async () => {
    await render("2026-12-12T12:00:00Z");
    const text = container.textContent ?? "";
    expect(text).toContain("93");
    expect(text).toContain("days to UTME");
    expect(text).toContain("15–25 March 2027");
    expect(text).toContain("20 February 2027");
    expect(text).toContain("70 days away");
    expect(text).toContain("25 minutes a day");
    expect(text).toContain("13 weeks left");
    expect(container.querySelector('a[href="/mock"]')).not.toBeNull();
  });

  it("WhatsApp share link carries the countdown text, no price", async () => {
    await render("2026-12-12T12:00:00Z");
    const link = container.querySelector<HTMLAnchorElement>('a[href^="https://wa.me/"]');
    expect(link).not.toBeNull();
    const decoded = decodeURIComponent(link!.href);
    expect(decoded).toContain("93 days to UTME 2027 (starts 15 March 2027)");
    expect(decoded).not.toMatch(/₦|subscribe/i);
  });

  it("copy button copies the status text", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    await render("2026-12-12T12:00:00Z");
    const button = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Copy for WhatsApp status"),
    );
    expect(button).toBeDefined();
    await act(async () => {
      button!.click();
    });
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining("93 days to UTME 2027"),
    );
    expect(container.textContent).toContain("Copied");
  });

  it("inside the exam window it drops the mock CTA and counts", async () => {
    await render("2027-03-20T12:00:00Z");
    const text = container.textContent ?? "";
    expect(text).toContain("UTME 2027 is on now");
    expect(text).not.toContain("days to UTME");
    expect(container.querySelector('a[href="/mock"]')).toBeNull();
  });
});
