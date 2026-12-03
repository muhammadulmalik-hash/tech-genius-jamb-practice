-- Record when a payment's subscription receipt email was sent,
-- so each payment's receipt is sent exactly once.
ALTER TABLE "Payment" ADD COLUMN "receiptSentAt" TIMESTAMP(3);
