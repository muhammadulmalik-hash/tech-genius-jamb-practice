-- First-touch marketing attribution on the student account: which
-- tagged link brought them here (see src/lib/attribution.ts). The
-- three utm_* values from the tg_attribution cookie are stored at
-- sign-up and never overwritten — the first link wins. Null when
-- the student arrived without a tagged link (direct visit, search,
-- or the native app). Existing accounts keep nulls: their landing
-- was never recorded, and no value may be invented for them.
ALTER TABLE "User" ADD COLUMN "utmSource" TEXT;
ALTER TABLE "User" ADD COLUMN "utmMedium" TEXT;
ALTER TABLE "User" ADD COLUMN "utmCampaign" TEXT;
