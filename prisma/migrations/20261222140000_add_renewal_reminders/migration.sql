-- Subscription-expiry renewal reminders (owner request
-- 2026-12-22): one claim row per student, subscription period
-- (endsAt) and reminder stage ("two-days" / "expiry"), so a
-- reminder can never be sent twice even under concurrent cron
-- runs. Idempotent, following the existing migration pattern.
CREATE TABLE IF NOT EXISTS "SubscriptionRenewalReminder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "subscriptionId" TEXT,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "stage" TEXT NOT NULL,
    "claimedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SubscriptionRenewalReminder_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SubscriptionRenewalReminder_userId_endsAt_stage_key" ON "SubscriptionRenewalReminder"("userId", "endsAt", "stage");
CREATE INDEX IF NOT EXISTS "SubscriptionRenewalReminder_endsAt_idx" ON "SubscriptionRenewalReminder"("endsAt");

DO $$ BEGIN
  ALTER TABLE "SubscriptionRenewalReminder" ADD CONSTRAINT "SubscriptionRenewalReminder_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "SubscriptionRenewalReminder" ADD CONSTRAINT "SubscriptionRenewalReminder_subscriptionId_fkey"
    FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- The daily reminder scan filters subscriptions by endsAt.
CREATE INDEX IF NOT EXISTS "Subscription_endsAt_idx" ON "Subscription"("endsAt");
