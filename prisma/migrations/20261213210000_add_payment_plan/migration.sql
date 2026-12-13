-- Pricing ladder: snapshot the chosen plan and its duration on the
-- payment at checkout, so granting never depends on later price
-- changes. Null on pre-ladder payments (old ₦3,000 month, 30 days).
ALTER TABLE "Payment" ADD COLUMN "plan" TEXT;
ALTER TABLE "Payment" ADD COLUMN "durationDays" INTEGER;
