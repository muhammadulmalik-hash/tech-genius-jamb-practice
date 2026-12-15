-- Group audio/video calls in private rooms (WebRTC mesh,
-- server relays signaling only, no recording).
CREATE TABLE IF NOT EXISTS "ChatCall" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "startedById" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "endedById" TEXT,
    CONSTRAINT "ChatCall_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "ChatCallParticipant" (
    "id" TEXT NOT NULL,
    "callId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "muted" BOOLEAN NOT NULL DEFAULT false,
    "cameraOn" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "ChatCallParticipant_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "ChatCallSignal" (
    "id" SERIAL NOT NULL,
    "callId" TEXT NOT NULL,
    "fromUserId" TEXT NOT NULL,
    "toUserId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChatCallSignal_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ChatCall_roomId_endedAt_idx" ON "ChatCall"("roomId", "endedAt");
CREATE INDEX IF NOT EXISTS "ChatCallParticipant_callId_leftAt_idx" ON "ChatCallParticipant"("callId", "leftAt");
CREATE UNIQUE INDEX IF NOT EXISTS "ChatCallParticipant_callId_userId_key" ON "ChatCallParticipant"("callId", "userId");
CREATE INDEX IF NOT EXISTS "ChatCallSignal_callId_toUserId_id_idx" ON "ChatCallSignal"("callId", "toUserId", "id");
DO $$ BEGIN
  ALTER TABLE "ChatCall" ADD CONSTRAINT "ChatCall_roomId_fkey"
    FOREIGN KEY ("roomId") REFERENCES "ChatRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ChatCall" ADD CONSTRAINT "ChatCall_startedById_fkey"
    FOREIGN KEY ("startedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ChatCallParticipant" ADD CONSTRAINT "ChatCallParticipant_callId_fkey"
    FOREIGN KEY ("callId") REFERENCES "ChatCall"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ChatCallParticipant" ADD CONSTRAINT "ChatCallParticipant_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "ChatCallSignal" ADD CONSTRAINT "ChatCallSignal_callId_fkey"
    FOREIGN KEY ("callId") REFERENCES "ChatCall"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
