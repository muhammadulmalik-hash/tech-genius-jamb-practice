// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import PrivacyPage, { metadata } from "./page";

// React 19's act() needs this flag in a test environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("Privacy page", () => {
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

  it("is not indexed by search engines", () => {
    // A legal page, not a search page — and it must stay out of
    // the sitemap too (see lib/seo PUBLIC_PAGES).
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.title).toContain("Privacy Policy");
  });

  it("renders the policy with its last-updated date and contact details", async () => {
    await act(async () => {
      root.render(<PrivacyPage />);
    });

    expect(container.querySelector("h1")?.textContent).toBe("Privacy Policy");
    const text = container.textContent ?? "";
    expect(text).toContain("Last updated: 5 December 2026");
    expect(text).toContain("techgenius872@gmail.com");
    expect(text).toContain("+234 913 471 1463");
  });

  it("covers what JAMB Practice collects, shares and deletes", async () => {
    await act(async () => {
      root.render(<PrivacyPage />);
    });

    const text = container.textContent ?? "";
    // What is collected.
    expect(text).toContain("secure hash");
    expect(text).toContain("Google");
    expect(text).toContain("Paystack");
    // Sharing: no sale, named processors only.
    expect(text).toContain("do not sell");
    expect(text).toContain("Vercel");
    expect(text).toContain("Prisma");
    // Deletion: clear history on the account page, or ask by email.
    expect(text).toContain("Clear history");
    // Children's privacy.
    expect(text).toContain("under 13");
  });
});
