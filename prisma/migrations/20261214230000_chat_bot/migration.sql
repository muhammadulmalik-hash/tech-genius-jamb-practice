-- Tech Genius Bot: clearly-labelled bot messages, admin-run
-- discussion sessions, queued replies/welcomes. Idempotent.
ALTER TABLE "ChatMessage" ADD COLUMN IF NOT EXISTS "isBot" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS "ChatBotSession" (
  "id" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT false,
  "startedById" TEXT,
  "startedAt" TIMESTAMP(3),
  "endsAt" TIMESTAMP(3),
  "nextPromptAt" TIMESTAMP(3),
  "promptIndex" INTEGER NOT NULL DEFAULT 0,
  "promptsPosted" INTEGER NOT NULL DEFAULT 0,
  "unansweredPrompts" INTEGER NOT NULL DEFAULT 0,
  "lastBotMessageAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChatBotSession_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "ChatBotQueue" (
  "id" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "replyToId" TEXT,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChatBotQueue_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ChatBotQueue_dueAt_createdAt_idx" ON "ChatBotQueue"("dueAt", "createdAt");
CREATE TABLE IF NOT EXISTS "ChatWelcome" (
  "userId" TEXT NOT NULL,
  "welcomedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChatWelcome_pkey" PRIMARY KEY ("userId")
);
-- Dedicated bot account: not a student, cannot sign in
-- (no password, unverified), name shown with a BOT label.
INSERT INTO "User" ("id", "email", "name", "role", "updatedAt")
VALUES ('tech-genius-bot', 'bot@techgeniusjambpractice.com', 'Tech Genius Bot', 'bot', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
