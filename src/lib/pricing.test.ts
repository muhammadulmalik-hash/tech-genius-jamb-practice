import { describe, expect, it } from "vitest";
import {
  formatNaira,
  getMonthlyPriceKobo,
  getMonthlyPriceNgn,
  MONTHLY_PRICE_NGN,
  SUBSCRIPTION_DAYS,
} from "./pricing";

describe("monthly price", () => {
  it("is the decided ₦3,000 per month", () => {
    expect(MONTHLY_PRICE_NGN).toBe(3000);
    expect(getMonthlyPriceNgn({})).toBe(3000);
    expect(getMonthlyPriceNgn()).toBe(3000);
  });

  it("takes the env var when set, and ignores a bad one", () => {
    expect(getMonthlyPriceNgn({ MONTHLY_PRICE_NGN: "5000" })).toBe(5000);
    expect(getMonthlyPriceNgn({ MONTHLY_PRICE_NGN: "abc" })).toBe(3000);
    expect(getMonthlyPriceNgn({ MONTHLY_PRICE_NGN: "-100" })).toBe(3000);
    expect(getMonthlyPriceNgn({ MONTHLY_PRICE_NGN: "  " })).toBe(3000);
  });

  it("converts to kobo for Paystack: ₦3,000 = 300,000 kobo", () => {
    expect(getMonthlyPriceKobo({})).toBe(300000);
    expect(getMonthlyPriceKobo({ MONTHLY_PRICE_NGN: "5000" })).toBe(500000);
  });

  it("formats Naira with commas", () => {
    expect(formatNaira(3000)).toBe("₦3,000");
    expect(formatNaira(100000)).toBe("₦100,000");
  });

  it("a month is 30 days", () => {
    expect(SUBSCRIPTION_DAYS).toBe(30);
  });
});
