import { describe, expect, it } from "vitest";
import { FAQ_ITEMS, HOME_SEO, pageMetadata } from "./seo";

describe("home page SEO — past questions", () => {
  it("mentions real past questions and the year range in the description", () => {
    expect(HOME_SEO.description).toContain("past questions");
    expect(HOME_SEO.description).toContain("2012");
    expect(HOME_SEO.description).toContain("2025");
    expect(HOME_SEO.description).not.toContain("Original practice questions");
    expect(HOME_SEO.description.length).toBeLessThanOrEqual(160);
  });

  it("carries the same description into the Open Graph and Twitter cards (WhatsApp preview)", () => {
    const meta = pageMetadata(HOME_SEO);
    const og = meta.openGraph;
    expect(og && typeof og === "object" && "description" in og ? og.description : undefined).toBe(
      HOME_SEO.description,
    );
    expect(meta.twitter?.description).toBe(HOME_SEO.description);
  });

  it("answers the past-questions question in the FAQ, with the two exceptions", () => {
    const item = FAQ_ITEMS.find((f) => f.question.includes("past questions"));
    expect(item).toBeDefined();
    expect(item?.answer).toContain("2012 to 2025");
    expect(item?.answer).toContain("Statistics");
    expect(item?.answer).toContain("Lekki Headmaster");
  });
});
