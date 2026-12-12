-- Free flashcards: first 10 flips per subject across topics.
CREATE TABLE "FlashcardFlip" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "batch" INTEGER NOT NULL,
    "questionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FlashcardFlip_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FlashcardFlip_userId_subject_batch_questionId_key" ON "FlashcardFlip"("userId", "subject", "batch", "questionId");
CREATE INDEX "FlashcardFlip_userId_subject_batch_idx" ON "FlashcardFlip"("userId", "subject", "batch");
ALTER TABLE "FlashcardFlip" ADD CONSTRAINT "FlashcardFlip_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
