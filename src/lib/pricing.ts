/**
 * The monthly subscription price — ONE configurable value.
 *
 * DECIDED 2026-12-02 by the user: ₦3,000 per month. Change it in
 * one place: the MONTHLY_PRICE_NGN env var (Vercel). The default
 * below is the decided ₦3,000, so a missing env var still charges
 * the decided price — never a different one.
 *
 * Charged in Naira, always: Paystack only accepts Naira on this
 * integration. Amounts on the wire are kobo (₦1 = 100 kobo).
 */

export const MONTHLY_PRICE_NGN = 3000;
/** One month of access, in days. */
export const SUBSCRIPTION_DAYS = 30;

/** The monthly price in Naira: the env var when set, else the decided ₦3,000. */
export function getMonthlyPriceNgn(env?: { MONTHLY_PRICE_NGN?: string }): number {
  const raw = (env ?? process.env).MONTHLY_PRICE_NGN?.trim();
  if (!raw) return MONTHLY_PRICE_NGN;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return MONTHLY_PRICE_NGN;
  return Math.round(parsed);
}

/** The monthly price in kobo, for Paystack. */
export function getMonthlyPriceKobo(env?: { MONTHLY_PRICE_NGN?: string }): number {
  return getMonthlyPriceNgn(env) * 100;
}

/** "₦3,000" — Naira formatting for display. */
export function formatNaira(amountNgn: number): string {
  return `₦${Math.round(amountNgn).toLocaleString("en-NG")}`;
}
