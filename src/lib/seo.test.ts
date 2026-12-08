import { describe, expect, it } from "vitest";
import { FAQ_ITEMS, HOME_SEO, MOCK_SEO, SITE_URL, organizationJsonLd, pageMetadata, webSiteJsonLd } from "./seo";

describe("home page SEO — past questions", () => {
  it("mentions real past questions in the description", () => {
    expect(HOME_SEO.description).toContain("past questions");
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

  it("points og:url and JSON-LD at the custom domain (WhatsApp preview)", () => {
    expect(SITE_URL).toBe("https://techgeniusjambpractice.com");
    const home = pageMetadata(HOME_SEO);
    const og = home.openGraph;
    expect(og && typeof og === "object" && "url" in og ? og.url : undefined).toBe(
      "https://techgeniusjambpractice.com/",
    );
    expect(pageMetadata(MOCK_SEO).openGraph).toMatchObject({
      url: "https://techgeniusjambpractice.com/mock",
    });
    expect(organizationJsonLd().url).toBe("https://techgeniusjambpractice.com/");
    expect(webSiteJsonLd().url).toBe("https://techgeniusjambpractice.com/");
  });

  it("answers the past-questions question in the FAQ", () => {
    const item = FAQ_ITEMS.find((f) => f.question.includes("past questions"));
    expect(item).toBeDefined();
    expect(item?.answer).toContain("real JAMB past questions");
    expect(item?.answer).not.toContain("Statistics");
    expect(item?.answer).not.toContain("Lekki Headmaster");
  });
});
