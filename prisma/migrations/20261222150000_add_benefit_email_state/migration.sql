-- Non-active subscriber benefit emails (owner request
-- 2026-12-22): one state row per student carrying the 48-hour
-- cadence, template rotation, atomic send claim and permanent
-- opt-out, so a benefit email can never be sent twice inside
-- 48 hours even under concurrent cron runs. Idempotent,
-- following the existing migration pattern.
CREATE TABLE IF NOT EXISTS "BenefitEmailState" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "lastSentAt" TIMESTAMP(3),
    "lastTemplateIndex" INTEGER,
    "claimedAt" TIMESTAMP(3),
    "claimedTemplateIndex" INTEGER,
    "optedOutAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "BenefitEmailState_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "BenefitEmailState_userId_key" ON "BenefitEmailState"("userId");
CREATE INDEX IF NOT EXISTS "BenefitEmailState_lastSentAt_idx" ON "BenefitEmailState"("lastSentAt");

DO $$ BEGIN
  ALTER TABLE "BenefitEmailState" ADD CONSTRAINT "BenefitEmailState_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
