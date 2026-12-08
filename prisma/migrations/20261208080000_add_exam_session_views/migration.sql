-- Record which questions a free user has opened, per test, so
-- the view budget survives reloads and the return from paying.
-- A non-subscriber may open any 10 distinct questions in a test
-- (see FREE_VIEW_LIMIT in src/lib/examSession.ts); the 11th
-- distinct question is refused server-side by
-- GET /api/exam-questions. Subscribers are never recorded here.
-- See src/lib/examSession.ts.

-- AlterTable
ALTER TABLE "ExamSession" ADD COLUMN "viewedIndices" JSONB NOT NULL DEFAULT '[]'::jsonb;
