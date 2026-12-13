-- Repair: production runtime reported missing pricing-ladder columns
-- (Payment.plan etc. / CentreMember.seatEndsAt) even though
-- 20261213210000_add_payment_plan is on main. This idempotent
-- migration creates anything missing and is a no-op where the
-- original migration already applied cleanly.
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "plan" TEXT;
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "durationDays" INTEGER;
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "quantity" INTEGER;
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "centreId" TEXT;
ALTER TABLE "CentreMember" ADD COLUMN IF NOT EXISTS "seatEndsAt" TIMESTAMP(3);
ALTER TABLE "Centre" ADD COLUMN IF NOT EXISTS "seatsLocked" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS "CentreSeat" (
    "id" TEXT NOT NULL,
    "centreId" TEXT NOT NULL,
    "assignedUserId" TEXT,
    "assignedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CentreSeat_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CentreSeat_centreId_idx" ON "CentreSeat"("centreId");
CREATE INDEX IF NOT EXISTS "CentreSeat_assignedUserId_idx" ON "CentreSeat"("assignedUserId");
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'CentreSeat_centreId_fkey'
    ) THEN
        ALTER TABLE "CentreSeat" ADD CONSTRAINT "CentreSeat_centreId_fkey"
            FOREIGN KEY ("centreId") REFERENCES "Centre"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
