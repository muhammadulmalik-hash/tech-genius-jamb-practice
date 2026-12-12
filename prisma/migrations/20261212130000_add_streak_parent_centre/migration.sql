-- Phase 2 slice C (strategy §2.7 streaks, §2.20 parent progress
-- link, §2.18 centre partner dashboard basics). Additive only:
-- one new column with a default, four new tables. No existing
-- row changes meaning; pricing and Paystack are untouched, and
-- there is deliberately no seat/payment table.
-- AUTHORED, NOT APPLIED: this slice is local-only. Apply with
-- the normal deploy path (prisma migrate deploy) only after the
-- slice is approved and merged.

-- AlterTable
ALTER TABLE "User" ADD COLUMN "role" TEXT NOT NULL DEFAULT 'student';

-- CreateTable
CREATE TABLE "StudyActivity" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "answeredCount" INTEGER NOT NULL,
    "minutes" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ParentLink" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "label" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ParentLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Centre" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "joinCodeHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Centre_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CentreMember" (
    "id" TEXT NOT NULL,
    "centreId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "joinedVia" TEXT NOT NULL,
    "removedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CentreMember_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StudyActivity_userId_createdAt_idx" ON "StudyActivity"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ParentLink_tokenHash_key" ON "ParentLink"("tokenHash");

-- CreateIndex
CREATE INDEX "ParentLink_userId_idx" ON "ParentLink"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Centre_joinCodeHash_key" ON "Centre"("joinCodeHash");

-- CreateIndex
CREATE INDEX "Centre_ownerId_idx" ON "Centre"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "CentreMember_centreId_userId_key" ON "CentreMember"("centreId", "userId");

-- CreateIndex
CREATE INDEX "CentreMember_userId_idx" ON "CentreMember"("userId");

-- AddForeignKey
ALTER TABLE "StudyActivity" ADD CONSTRAINT "StudyActivity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParentLink" ADD CONSTRAINT "ParentLink_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Centre" ADD CONSTRAINT "Centre_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreMember" ADD CONSTRAINT "CentreMember_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "Centre"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CentreMember" ADD CONSTRAINT "CentreMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
