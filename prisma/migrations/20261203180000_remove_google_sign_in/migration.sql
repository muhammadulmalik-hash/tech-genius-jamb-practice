-- Remove Sign in with Google (removed 2026-12-03 at the owner's request).
--
-- User.googleId held Google's "sub" for a linked Google account; the
-- column and its unique index go away. User.passwordHash becomes
-- required again: Google sign-in never ran in production (no OAuth
-- credentials were ever set, so the button stayed hidden and the
-- callback refused every attempt), so no password-less account
-- exists and every row already has a hash.
DROP INDEX IF EXISTS "User_googleId_key";
ALTER TABLE "User" DROP COLUMN "googleId";
ALTER TABLE "User" ALTER COLUMN "passwordHash" SET NOT NULL;
