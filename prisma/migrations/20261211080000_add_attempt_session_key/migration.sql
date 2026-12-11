-- One saved attempt per sitting of a test: the leave
-- auto-submit (closing, minimising or refreshing a timed mock)
-- and the final submit of the same sitting now carry the
-- session key and the sitting's start time, so the final
-- submit replaces the auto-submit's row instead of adding a
-- second attempt for one test. The session key alone names
-- the test, never one sitting (the mock group cycles 1..7, a
-- practice subject keeps its settings) — the start time is
-- what tells sittings apart, so a later sitting of the same
-- test is still its own attempt. Rows saved before this have
-- neither value; nulls are distinct in the unique index, so
-- those rows are never tied together. See
-- POST /api/attempts and src/components/ExamRoom.tsx.

-- AlterTable
ALTER TABLE "Attempt" ADD COLUMN "sessionKey" TEXT;
ALTER TABLE "Attempt" ADD COLUMN "startedAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "Attempt_userId_sessionKey_startedAt_key" ON "Attempt"("userId", "sessionKey", "startedAt");
