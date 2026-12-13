"use client";
import PlanPicker from "@/components/PlanPicker";
/** Loved ones pick any plan (price + duration shown) and go
 * straight to Paystack checkout — no sign-in, no account. The
 * server scopes payment to the parent-link student and prices
 * the chosen plan itself. */
export default function ParentGiftForm({ token, studentFirstName }: { token: string; studentFirstName: string; priceDisplay?: string; label?: string }) {
  return (
    <PlanPicker
      endpoint="/api/parent-gift/initialize"
      extraBody={{ token }}
      verb={`Gift ${studentFirstName}'s subscription`}
    />
  );
}
