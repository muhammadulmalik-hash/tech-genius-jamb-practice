-- Each offline full-mock download advances the shared mock-group
-- rotation. The counter lives on the user because download rows
-- are deleted when a pack expires or leaves the device.
ALTER TABLE "User" ADD COLUMN "offlineMockDownloadCount" INTEGER NOT NULL DEFAULT 0;

-- Seed from full-mock downloads still on record, so a student who
-- already downloaded one moves to the next group, not the same one.
UPDATE "User" u
SET "offlineMockDownloadCount" = (
  SELECT COUNT(*) FROM "OfflinePackDownload" d
  WHERE d."userId" = u."id" AND d."kind" = 'full-mock'
);
