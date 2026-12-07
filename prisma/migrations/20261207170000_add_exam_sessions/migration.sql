-- Pin one exam per student per test, so the questions are
-- served to the browser one at a time from the server instead
-- of all 180 (mock) or 280 (practice) stems in the page.
-- The pin records the exact question ids, in the order the
-- assembly produced them, with the batch they came from — so a
-- later visit reuses the same batch, group and shuffled order
-- instead of drawing a fresh exam. See src/lib/examSession.ts.

-- CreateTable
CREATE TABLE "ExamSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionKey" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "durationMin" INTEGER,
    "subjects" TEXT[] NOT NULL,
    "sections" JSONB NOT NULL,
    "batch" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExamSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExamSession_userId_sessionKey_key" ON "ExamSession"("userId", "sessionKey");

-- CreateIndex
CREATE INDEX "ExamSession_expiresAt_idx" ON "ExamSession"("expiresAt");

-- AddForeignKey
ALTER TABLE "ExamSession" ADD CONSTRAINT "ExamSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
