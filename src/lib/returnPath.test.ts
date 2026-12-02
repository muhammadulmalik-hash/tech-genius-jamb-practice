import { describe, expect, it } from "vitest";
import { isSafeReturnPath } from "./returnPath";

describe("isSafeReturnPath", () => {
  it("accepts the mock and practice pages, with any query string", () => {
    expect(isSafeReturnPath("/mock")).toBe(true);
    expect(
      isSafeReturnPath("/mock?subjects=mathematics,physics,chemistry&shuffle=1"),
    ).toBe(true);
    expect(isSafeReturnPath("/practice?subject=physics")).toBe(true);
    expect(isSafeReturnPath("/practice?subject=physics&timed=1")).toBe(true);
  });

  it("rejects every other page", () => {
    expect(isSafeReturnPath("/subscribe")).toBe(false);
    expect(isSafeReturnPath("/account")).toBe(false);
    expect(isSafeReturnPath("/")).toBe(false);
    expect(isSafeReturnPath("/results")).toBe(false);
  });

  it("rejects off-site and tricky values", () => {
    expect(isSafeReturnPath("https://evil.example/mock")).toBe(false);
    expect(isSafeReturnPath("//evil.example/mock")).toBe(false);
    expect(isSafeReturnPath("/mock/../subscribe")).toBe(false);
    expect(isSafeReturnPath("/mock\\")).toBe(false);
    expect(isSafeReturnPath("")).toBe(false);
    expect(isSafeReturnPath(undefined)).toBe(false);
    expect(isSafeReturnPath(null)).toBe(false);
    expect(isSafeReturnPath(42)).toBe(false);
  });
});
