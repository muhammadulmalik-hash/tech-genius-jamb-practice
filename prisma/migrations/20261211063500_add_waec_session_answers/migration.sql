-- The student's picked answers so far on a WAEC test, as
-- [{id, chosen}] in pinned order (see `answers` on
-- WaecSession in the schema) — saved as the student answers,
-- so a refresh resumes their picks instead of starting empty.
-- Nullable-with-default: rows pinned before this migration
-- read back as no answers, exactly like a fresh test.
-- Stems are never stored here; the view budget still gates
-- every stem through GET /api/waec/questions, and the scoring
-- route still caps non-subscribers at the first 10.

-- AlterTable
ALTER TABLE "WaecSession" ADD COLUMN "answers" JSONB NOT NULL DEFAULT '[]'::jsonb;
