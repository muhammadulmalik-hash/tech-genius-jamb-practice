import { describe, expect, it } from "vitest";
import {
  CENTRE_SEAT_MIN_STUDENTS,
  CENTRE_SEAT_PRICE_NGN,
  isValidSeatQuantity,
  formatNaira,
  getMonthlyPriceKobo,
  getMonthlyPriceNgn,
  MONTHLY_PRICE_NGN,
  planById,
  planCheckoutPath,
  planLabel,
  SUBSCRIPTION_DAYS,
  SUBSCRIPTION_PLANS,
} from "./pricing";

describe("pricing ladder", () => {
  it("is Starter Week ₦500/7d, Monthly ₦1,500/30d, Term ₦3,000/90d, Admission Year ₦10,000/365d", () => {
    expect(SUBSCRIPTION_PLANS.map((p) => [p.id, p.priceNgn, p.days])).toEqual([
      ["week", 500, 7],
      ["month", 1500, 30],
      ["term", 3000, 90],
      ["year", 10000, 365],
    ]);
  });

  it("monthly price is ₦1,500", () => {
    expect(MONTHLY_PRICE_NGN).toBe(1500);
    expect(getMonthlyPriceNgn()).toBe(1500);
    expect(getMonthlyPriceKobo()).toBe(150000);
  });

  it("centre seats are ₦2,000 per student per 3 months, minimum 10, not a student plan", () => {
    expect(CENTRE_SEAT_PRICE_NGN).toBe(2000);
    expect(CENTRE_SEAT_MIN_STUDENTS).toBe(10);
    expect(SUBSCRIPTION_PLANS.some((p) => p.priceNgn === CENTRE_SEAT_PRICE_NGN && p.days === 90)).toBe(false);
    // Minimum 10, multiples of 10 only.
    expect(isValidSeatQuantity(10)).toBe(true);
    expect(isValidSeatQuantity(20)).toBe(true);
    expect(isValidSeatQuantity(500)).toBe(true);
    expect(isValidSeatQuantity(0)).toBe(false);
    expect(isValidSeatQuantity(9)).toBe(false);
    expect(isValidSeatQuantity(15)).toBe(false);
    expect(isValidSeatQuantity(510)).toBe(false);
  });

  it("planById only accepts real plan ids", () => {
    expect(planById("term")?.priceNgn).toBe(3000);
    expect(planById("free")).toBeNull();
    expect(planById(undefined)).toBeNull();
    expect(planById(500)).toBeNull();
  });

  it("plan deep links point at that plan's checkout", () => {
    expect(SUBSCRIPTION_PLANS.map((p) => planCheckoutPath(p.id))).toEqual([
      "/subscribe?plan=week",
      "/subscribe?plan=month",
      "/subscribe?plan=term",
      "/subscribe?plan=year",
    ]);
  });

  it("labels show price and duration", () => {
    expect(planLabel(planById("week")!)).toBe("Starter Week — ₦500 for 7 days");
    expect(planLabel(planById("year")!)).toBe("Admission Year — ₦10,000 for 12 months");
  });

  it("formats Naira with commas; a month is 30 days", () => {
    expect(formatNaira(1500)).toBe("₦1,500");
    expect(SUBSCRIPTION_DAYS).toBe(30);
  });
});
