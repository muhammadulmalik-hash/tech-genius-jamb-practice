-- Chatroom unread badge fix: distinguish a genuine chatroom
-- open (mark-read) from the old auto-baseline the badge poll
-- created at "now", which suppressed the badge for every
-- message already in the chatroom — including for brand-new
-- accounts. openedAt is set only by a real mark-read.
ALTER TABLE "ChatReadState" ADD COLUMN IF NOT EXISTS "openedAt" TIMESTAMP(3);
-- Backfill genuine readers: the auto-baseline wrote both read
-- points as the same instant, while a real mark-read moved at
-- least one point to a message/announcement timestamp, so the
-- two points differ. Rows left null are treated as never
-- opened and badge for available messages until next open.
UPDATE "ChatReadState"
SET "openedAt" = "updatedAt"
WHERE "openedAt" IS NULL AND "lastReadAt" <> "announcementReadAt";
