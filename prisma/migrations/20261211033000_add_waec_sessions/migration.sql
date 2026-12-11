-- One WAEC / GCE practice test a student has started — the
-- WAEC counterpart of ExamSession, on its own table on purpose.
-- WAEC free-test starts are counted from THIS table only (see
-- countWaecFreeTestStarts in src/lib/waecSession), so a WAEC
-- start can never change the JAMB free-start count
-- (ExamSession rows with freeStart true), and a JAMB start can
-- never change the WAEC count. The row pins the test: the
-- usable question ids of the paper in the shuffled order the
-- student was given when the test started, plus the display
-- indices they have opened (the 10-question view budget) and
-- whether the start was free. See src/lib/waecSession.ts.

-- CreateTable
CREATE TABLE "WaecSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionKey" TEXT NOT NULL,
    "subjectSlug" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "questionIds" JSONB NOT NULL,
    "viewedIndices" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "freeStart" BOOLEAN NOT NULL DEFAULT true,
    "timed" BOOLEAN NOT NULL DEFAULT false,
    "deadline" TIMESTAMP(3),
    "durationMin" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WaecSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WaecSession_userId_sessionKey_key" ON "WaecSession"("userId", "sessionKey");

-- CreateIndex
CREATE INDEX "WaecSession_expiresAt_idx" ON "WaecSession"("expiresAt");

-- AddForeignKey
ALTER TABLE "WaecSession" ADD CONSTRAINT "WaecSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
