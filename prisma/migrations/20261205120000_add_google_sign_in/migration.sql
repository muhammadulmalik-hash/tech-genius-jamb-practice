-- Sign in with Google: link a Google account to a student account.
--
-- User.googleId holds Google's "sub" (the stable account id),
-- unique so one Google account links to at most one student.
-- User.passwordHash becomes nullable: a Google-only account has
-- no password, and password sign-in rejects a null hash (see
-- src/lib/auth.ts verifyPassword). Existing accounts are
-- untouched — every password account keeps its hash.
ALTER TABLE "User" ADD COLUMN "googleId" TEXT;
ALTER TABLE "User" ALTER COLUMN "passwordHash" DROP NOT NULL;
CREATE UNIQUE INDEX "User_googleId_key" ON "User"("googleId");
