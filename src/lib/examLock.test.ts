// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { getExamKind, isExamActive, setExamActive, subscribeExamKind } from "./examLock";

describe("examLock", () => {
  afterEach(() => setExamActive(null));

  it("is clear when nothing is in progress", () => {
    expect(isExamActive()).toBe(false);
    expect(getExamKind()).toBeNull();
  });

  it("carries the kind of test in progress", () => {
    setExamActive("practice");
    expect(isExamActive()).toBe(true);
    expect(getExamKind()).toBe("practice");
    setExamActive("mock");
    expect(getExamKind()).toBe("mock");
    setExamActive("waec");
    expect(getExamKind()).toBe("waec");
  });

  it("clears with null", () => {
    setExamActive("mock");
    setExamActive(null);
    expect(isExamActive()).toBe(false);
    expect(getExamKind()).toBeNull();
  });

  it("tells kind subscribers what changed", () => {
    const seen: (string | null)[] = [];
    const stop = subscribeExamKind((kind) => seen.push(kind));
    setExamActive("practice");
    setExamActive(null);
    stop();
    expect(seen).toEqual(["practice", null]);
  });

  it("tells kind subscribers about a WAEC test", () => {
    const seen: (string | null)[] = [];
    const stop = subscribeExamKind((kind) => seen.push(kind));
    setExamActive("waec");
    setExamActive(null);
    stop();
    expect(seen).toEqual(["waec", null]);
  });
});
