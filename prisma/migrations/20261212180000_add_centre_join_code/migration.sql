-- Keep the plain join code so the owner dashboard can always show it.
-- Existing centres get NULL and generate a fresh code once from the dashboard.
ALTER TABLE "Centre" ADD COLUMN "joinCode" TEXT;
