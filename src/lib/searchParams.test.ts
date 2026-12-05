import { describe, expect, it } from "vitest";
import { firstSearchParam } from "./searchParams";

describe("firstSearchParam", () => {
  it("returns a single value as it is", () => {
    expect(firstSearchParam("TGJAMB-1-aaaa")).toBe("TGJAMB-1-aaaa");
  });

  it("takes the first value when a parameter repeats", () => {
    expect(firstSearchParam(["TGJAMB-1-aaaa", "TGJAMB-1-aaaa"])).toBe("TGJAMB-1-aaaa");
  });

  it("returns an empty string when the parameter is missing", () => {
    expect(firstSearchParam(undefined)).toBe("");
    expect(firstSearchParam([])).toBe("");
  });
});
