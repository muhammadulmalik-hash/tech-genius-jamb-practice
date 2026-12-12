-- Mistake Cards (strategy section 2.6): spaced-repetition
-- schedule for flashcards auto-generated from questions the
-- student answered and got wrong. Card content is re-derived
-- from saved Attempt rows on every read (src/lib/mistakeCards.ts)
-- and is never stored here — this table holds only the schedule
-- (repetitions, interval, lapses, next due date), one row per
-- (student, question). Additive only: no existing table or row
-- is touched. AUTHORED, NOT APPLIED by the Phase 2 slice; the
-- production build's prisma migrate deploy applies it on merge.

-- CreateTable
CREATE TABLE "MistakeCardState" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "repetitions" INTEGER NOT NULL DEFAULT 0,
    "intervalDays" INTEGER NOT NULL DEFAULT 1,
    "lapses" INTEGER NOT NULL DEFAULT 0,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "lastReviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MistakeCardState_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MistakeCardState_userId_dueAt_idx" ON "MistakeCardState"("userId", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "MistakeCardState_userId_questionId_key" ON "MistakeCardState"("userId", "questionId");

-- AddForeignKey
ALTER TABLE "MistakeCardState" ADD CONSTRAINT "MistakeCardState_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
