-- Inbox friends + direct messages (owner-approved design
-- 2026-12-15). A DM thread is a two-member ChatRoom with
-- kind='dm'; friendships/blocks are new tables. Idempotent,
-- following the existing chat migration pattern.
ALTER TABLE "ChatRoom" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'group';
ALTER TABLE "ChatRoom" ADD COLUMN IF NOT EXISTS "dmPairKey" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "ChatRoom_dmPairKey_key" ON "ChatRoom"("dmPairKey");
ALTER TABLE "ChatRoomMember" ADD COLUMN IF NOT EXISTS "typingAt" TIMESTAMP(3);
ALTER TABLE "ChatRoomMember" ADD COLUMN IF NOT EXISTS "lastSeenAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "ChatFriendship" (
    "id" TEXT NOT NULL,
    "pairKey" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "addresseeId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "declinedAt" TIMESTAMP(3),
    "lastRequestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ChatFriendship_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ChatFriendship_pairKey_key" ON "ChatFriendship"("pairKey");
CREATE INDEX IF NOT EXISTS "ChatFriendship_addresseeId_status_idx" ON "ChatFriendship"("addresseeId", "status");
CREATE INDEX IF NOT EXISTS "ChatFriendship_requesterId_status_idx" ON "ChatFriendship"("requesterId", "status");
CREATE INDEX IF NOT EXISTS "ChatFriendship_requesterId_lastRequestedAt_idx" ON "ChatFriendship"("requesterId", "lastRequestedAt");

CREATE TABLE IF NOT EXISTS "ChatBlock" (
    "id" TEXT NOT NULL,
    "blockerId" TEXT NOT NULL,
    "blockedId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChatBlock_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ChatBlock_blockerId_blockedId_key" ON "ChatBlock"("blockerId", "blockedId");
CREATE INDEX IF NOT EXISTS "ChatBlock_blockedId_idx" ON "ChatBlock"("blockedId");

DO $$ BEGIN
  ALTER TABLE "ChatFriendship" ADD CONSTRAINT "ChatFriendship_requesterId_fkey"
    FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ChatFriendship" ADD CONSTRAINT "ChatFriendship_addresseeId_fkey"
    FOREIGN KEY ("addresseeId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ChatBlock" ADD CONSTRAINT "ChatBlock_blockerId_fkey"
    FOREIGN KEY ("blockerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ChatBlock" ADD CONSTRAINT "ChatBlock_blockedId_fkey"
    FOREIGN KEY ("blockedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
