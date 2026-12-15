-- Voice notes in chat (public + private rooms), replacing
-- group audio/video calls (owner's direction 2026-12-15).
-- Idempotent, following the existing chat migration pattern.
-- Call tables are left in place (no destructive drop); the
-- call UI and APIs are removed, so no new calls can start.
ALTER TABLE "ChatMessage" ADD COLUMN IF NOT EXISTS "voice" BYTEA;
ALTER TABLE "ChatMessage" ADD COLUMN IF NOT EXISTS "voiceType" TEXT;
ALTER TABLE "ChatMessage" ADD COLUMN IF NOT EXISTS "voiceDuration" INTEGER;
