import { describe, expect, it } from "vitest";
import { containsArabic, directionFor } from "./rtl";

describe("containsArabic", () => {
  it("finds Arabic in a full Arabic sentence", () => {
    expect(containsArabic("ما هو اسمك؟")).toBe(true);
  });

  it("finds Arabic after a leading number", () => {
    expect(containsArabic("1. ما هو اسمك؟")).toBe(true);
  });

  it("finds Arabic presentation forms", () => {
    expect(containsArabic("ﺍﻟﺴﻼﻡ")).toBe(true);
  });

  it("finds Arabic-Indic digits", () => {
    expect(containsArabic("٣٤٥")).toBe(true);
  });

  it("does not flag plain English", () => {
    expect(containsArabic("What is your name?")).toBe(false);
  });

  it("does not flag numbers and punctuation alone", () => {
    expect(containsArabic("1. 2 + 3 = 5")).toBe(false);
  });

  it("does not flag an empty string", () => {
    expect(containsArabic("")).toBe(false);
  });
});

describe("directionFor", () => {
  it("is rtl for Arabic content", () => {
    expect(directionFor("ما هو اسمك؟")).toBe("rtl");
  });

  it("is rtl when Arabic appears anywhere in the text", () => {
    expect(directionFor("Question 1: ما هو اسمك؟")).toBe("rtl");
  });

  it("is ltr for English content", () => {
    expect(directionFor("What is your name?")).toBe("ltr");
  });

  it("is ltr for empty content", () => {
    expect(directionFor("")).toBe("ltr");
  });
});
