-- Record when a student's welcome email was sent, so each
-- account gets the welcome exactly once.
ALTER TABLE "User" ADD COLUMN "welcomeSentAt" TIMESTAMP(3);
