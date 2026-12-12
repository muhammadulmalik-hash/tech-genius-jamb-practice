import { describe, expect, it } from "vitest";
import {
  buildFacebookShareUrl,
  buildScoreCardSvg,
  buildScoreCardUrl,
  buildShareText,
  buildWhatsAppShareUrl,
  formatCardDate,
  formatScore,
  scoreBandLine,
  scoreCardFileName,
  scorePercent,
  type ScoreCardData,
} from "./scoreCard";

const mock: ScoreCardData = {
  title: "JAMB Mock Exam",
  totalScore: 330,
  totalPossible: 400,
  subjects: [
    { name: "Use of English", score: 88, correct: 53, total: 60 },
    { name: "Mathematics", score: 82, correct: 33, total: 40 },
    { name: "Physics", score: 79, correct: 32, total: 40 },
    { name: "Chemistry", score: 81, correct: 32, total: 40 },
  ],
  date: new Date("2026-12-12T10:00:00Z"),
};

describe("formatScore / scorePercent", () => {
  it("formats a mock score out of 400", () => {
    expect(formatScore(330, 400)).toBe("330 / 400");
    expect(scorePercent(330, 400)).toBe(83);
  });
  it("formats practice out of 100 and clamps out-of-range values", () => {
    expect(formatScore(72.6, 100)).toBe("73 / 100");
    expect(formatScore(450, 400)).toBe("400 / 400");
    expect(formatScore(-5, 400)).toBe("0 / 400");
    expect(scorePercent(10, 0)).toBe(0);
  });
});

describe("buildScoreCardUrl", () => {
  it("tags the link for attribution", () => {
    const url = new URL(buildScoreCardUrl());
    expect(url.origin).toBe("https://techgeniusjambpractice.com");
    expect(url.searchParams.get("utm_source")).toBe("score-card");
    expect(url.searchParams.get("utm_medium")).toBe("share");
    expect(url.searchParams.get("utm_campaign")).toBe("jamb-practice");
  });
});

describe("buildShareText", () => {
  it("carries score, breakdown and link — no price, no personal data", () => {
    const text = buildShareText(mock);
    expect(text).toContain("330 / 400");
    expect(text).toContain("Use of English: 88/100");
    expect(text).toContain("utm_source=score-card");
    expect(text).not.toMatch(/₦|free|@|price/i);
  });
});

describe("share links", () => {
  it("builds a WhatsApp link with the text encoded", () => {
    const link = buildWhatsAppShareUrl("330 / 400 & proud");
    expect(link.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(link.split("text=")[1])).toBe("330 / 400 & proud");
  });
  it("builds a Facebook sharer link with url and quote", () => {
    const link = new URL(buildFacebookShareUrl("https://example.com/?a=1", "my score"));
    expect(link.hostname).toBe("www.facebook.com");
    expect(link.searchParams.get("u")).toBe("https://example.com/?a=1");
    expect(link.searchParams.get("quote")).toBe("my score");
  });
});

describe("buildScoreCardSvg", () => {
  it("renders branding, score, subjects, date and site", () => {
    const svg = buildScoreCardSvg(mock);
    expect(svg).toContain("TECH GENIUS");
    expect(svg).toContain(">330<");
    expect(svg).toContain("/ 400");
    expect(svg).toContain("Mathematics");
    expect(svg).toContain("82/100");
    expect(svg).toContain("techgeniusjambpractice.com");
    expect(svg).toContain(formatCardDate(mock.date));
  });
  it("escapes XML in titles and subject names", () => {
    const svg = buildScoreCardSvg({
      ...mock,
      title: 'Mock <script>"x"</script>',
      subjects: [{ name: "A & B", score: 50, correct: 1, total: 2 }],
    });
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("A &amp; B");
  });
  it("caps the breakdown at four subjects", () => {
    const svg = buildScoreCardSvg({
      ...mock,
      subjects: [...mock.subjects, { name: "Biology", score: 90, correct: 36, total: 40 }],
    });
    expect(svg).not.toContain("Biology");
  });
});

describe("scoreBandLine / file name / date", () => {
  it("matches encouragement to the band", () => {
    expect(scoreBandLine(330, 400)).toMatch(/Outstanding/);
    expect(scoreBandLine(120, 400)).toMatch(/started somewhere/);
  });
  it("names the download after score and date", () => {
    expect(scoreCardFileName(mock)).toBe("tech-genius-score-330-of-400-2026-12-12.png");
  });
  it("formats the date plainly", () => {
    expect(formatCardDate(new Date(2026, 11, 12))).toBe("12 December 2026");
  });
});

describe("score card identity", () => {
  it("includes username and photo in svg and share text", async () => {
    const { buildScoreCardSvg, buildShareText } = await import("./scoreCard");
    const data = { title:"JAMB Mock Exam", totalScore:300, totalPossible:400, subjects:[], date:new Date("2026-12-12"), username:"Adaeze Okafor", photoDataUrl:"data:image/jpeg;base64,abc" };
    expect(buildScoreCardSvg(data)).toContain("Adaeze Okafor");
    expect(buildScoreCardSvg(data)).toContain("data:image/jpeg;base64,abc");
    expect(buildShareText(data)).toContain("Adaeze Okafor scored 300 / 400");
  });
});
