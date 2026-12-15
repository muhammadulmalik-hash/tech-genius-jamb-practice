-- Tech Genius Bot simplified to welcome-only (2026-12-15):
-- admin On/Off switch, default On. Stops any running
-- discussion session and drops queued prompts/replies so
-- nothing but first-message welcomes can ever post.
-- Existing bot messages stay. Idempotent.
ALTER TABLE "ChatBotSession" ADD COLUMN IF NOT EXISTS "welcomeEnabled" BOOLEAN NOT NULL DEFAULT true;
UPDATE "ChatBotSession" SET "active" = false, "endsAt" = NULL, "nextPromptAt" = NULL WHERE "active" = true;
DELETE FROM "ChatBotQueue" WHERE "kind" <> 'welcome';
