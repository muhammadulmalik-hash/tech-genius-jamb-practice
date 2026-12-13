-- Pricing ladder: snapshot the chosen plan and its duration on the
-- payment at checkout, so granting never depends on later price
-- changes. Null on pre-ladder payments (old ₦3,000 month, 30 days).
ALTER TABLE "Payment" ADD COLUMN "plan" TEXT;
ALTER TABLE "Payment" ADD COLUMN "durationDays" INTEGER;
-- Centre seats: quantity + centre on the payment, seat pool rows,
-- and each member's seat expiry.
ALTER TABLE "Payment" ADD COLUMN "quantity" INTEGER;
ALTER TABLE "Payment" ADD COLUMN "centreId" TEXT;
ALTER TABLE "CentreMember" ADD COLUMN "seatEndsAt" TIMESTAMP(3);
CREATE TABLE "CentreSeat" (
    "id" TEXT NOT NULL,
    "centreId" TEXT NOT NULL,
    "assignedUserId" TEXT,
    "assignedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CentreSeat_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CentreSeat_centreId_idx" ON "CentreSeat"("centreId");
CREATE INDEX "CentreSeat_assignedUserId_idx" ON "CentreSeat"("assignedUserId");
ALTER TABLE "CentreSeat" ADD CONSTRAINT "CentreSeat_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Centre" ADD COLUMN "seatsLocked" BOOLEAN NOT NULL DEFAULT false;
