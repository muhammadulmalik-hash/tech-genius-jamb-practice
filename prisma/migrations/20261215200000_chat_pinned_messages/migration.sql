-- Pinned messages (owner request 2026-12-15): one pin per
-- scope (public chatroom / private room / DM thread),
-- pinning another message replaces the previous pin.
-- Idempotent, following the existing chat migration pattern.
CREATE TABLE IF NOT EXISTS "ChatPin" (
    "id" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "roomId" TEXT,
    "messageId" TEXT NOT NULL,
    "pinnedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ChatPin_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ChatPin_scopeKey_key" ON "ChatPin"("scopeKey");
CREATE INDEX IF NOT EXISTS "ChatPin_roomId_idx" ON "ChatPin"("roomId");
CREATE INDEX IF NOT EXISTS "ChatPin_messageId_idx" ON "ChatPin"("messageId");

DO $$ BEGIN
  ALTER TABLE "ChatPin" ADD CONSTRAINT "ChatPin_roomId_fkey"
    FOREIGN KEY ("roomId") REFERENCES "ChatRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ChatPin" ADD CONSTRAINT "ChatPin_messageId_fkey"
    FOREIGN KEY ("messageId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ChatPin" ADD CONSTRAINT "ChatPin_pinnedById_fkey"
    FOREIGN KEY ("pinnedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
