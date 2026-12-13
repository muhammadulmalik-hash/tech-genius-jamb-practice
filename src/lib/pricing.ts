/**
 * The pricing ladder — ONE catalogue, decided from the competitor
 * strategy (§3.4) and approved for launch 2026-12-13. Every plan
 * gives the same full access (JAMB + WAEC/GCE + novel + offline
 * packs); only price and duration differ. Extending stacks days
 * onto the current end date, so a Starter Week is never wasted
 * when a student moves to a longer plan.
 *
 * Charged in Naira, always: Paystack only accepts Naira on this
 * integration. Amounts on the wire are kobo (₦1 = 100 kobo).
 * Prices appear only at the paywall, dashboard, subscribe page
 * and centre materials — never on public pages.
 */

export type SubscriptionPlan = {
  id: "week" | "month" | "term" | "year";
  name: string;
  priceNgn: number;
  days: number;
  /** "7 days", "30 days", "3 months", "12 months" */
  durationLabel: string;
  note: string;
};

export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  { id: "week", name: "Starter Week", priceNgn: 500, days: 7, durationLabel: "7 days", note: "A one-week sprint to start" },
  { id: "month", name: "Monthly", priceNgn: 1500, days: 30, durationLabel: "30 days", note: "Flexible, month by month" },
  { id: "term", name: "Term", priceNgn: 3000, days: 90, durationLabel: "3 months", note: "₦1,000 a month" },
  { id: "year", name: "Admission Year", priceNgn: 10000, days: 365, durationLabel: "12 months", note: "The full admission year, no renewals" },
];

/** Centre seats: per student per 3 months, minimum 10 students.
 *  Centre dashboard only — never in the student plan picker. */
export const CENTRE_SEAT_PRICE_NGN = 2000;
export const CENTRE_SEAT_MIN_STUDENTS = 10;
/** Seats are sold in multiples of 10 (10, 20, 30, …). */
export const CENTRE_SEAT_STEP = 10;
export function isValidSeatQuantity(quantity: number): boolean {
  return (
    Number.isInteger(quantity) &&
    quantity >= CENTRE_SEAT_MIN_STUDENTS &&
    quantity <= 500 &&
    quantity % CENTRE_SEAT_STEP === 0
  );
}
export const CENTRE_SEAT_DAYS = 90;

/** The monthly plan price — kept for paywall/dashboard wording. */
export const MONTHLY_PRICE_NGN = 1500;
/** One month of access, in days (set rotation counts in months). */
export const SUBSCRIPTION_DAYS = 30;
/** Pre-ladder monthly price: payments started before the ladder
 *  launch carry no plan and grant 30 days at this price. */
export const LEGACY_MONTHLY_PRICE_NGN = 3000;

export function planById(id: unknown): SubscriptionPlan | null {
  return SUBSCRIPTION_PLANS.find((p) => p.id === id) ?? null;
}

/**
 * Deep link that opens checkout for one plan — used in emails so
 * each plan's link goes straight to its Paystack checkout (after
 * sign-in if needed): /subscribe?plan=week | month | term | year.
 */
export function planCheckoutPath(planId: SubscriptionPlan["id"]): string {
  return `/subscribe?plan=${planId}`;
}

/** The monthly plan price in Naira. */
export function getMonthlyPriceNgn(): number {
  return MONTHLY_PRICE_NGN;
}

/** The monthly plan price in kobo, for Paystack. */
export function getMonthlyPriceKobo(): number {
  return MONTHLY_PRICE_NGN * 100;
}

/** "₦1,500" — Naira formatting for display. */
export function formatNaira(amountNgn: number): string {
  return `₦${Math.round(amountNgn).toLocaleString("en-NG")}`;
}

/** "Term — ₦3,000 for 3 months" */
export function planLabel(plan: SubscriptionPlan): string {
  return `${plan.name} — ${formatNaira(plan.priceNgn)} for ${plan.durationLabel}`;
}
