-- Native Google sign-in for the Android app (PKCE + deep link).
--
-- GoogleAppAuthFlow holds the pending authorization (state +
-- S256 code challenge) for 10 minutes; GoogleAppHandoffToken
-- holds the one-time token the app trades for a session, for
-- 5 minutes. Only the SHA-256 hash of a handoff token is stored.
-- Both rows are single-use: deleted when they are consumed, so
-- a replayed code, state or token cannot sign anyone in.

-- CreateTable
CREATE TABLE "GoogleAppAuthFlow" (
    "id" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "codeChallenge" TEXT NOT NULL,
    "next" TEXT NOT NULL DEFAULT '/account',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GoogleAppAuthFlow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GoogleAppAuthFlow_state_key" ON "GoogleAppAuthFlow"("state");

-- CreateIndex
CREATE INDEX "GoogleAppAuthFlow_expiresAt_idx" ON "GoogleAppAuthFlow"("expiresAt");

-- CreateTable
CREATE TABLE "GoogleAppHandoffToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "destination" TEXT NOT NULL DEFAULT '/account',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GoogleAppHandoffToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GoogleAppHandoffToken_tokenHash_key" ON "GoogleAppHandoffToken"("tokenHash");

-- CreateIndex
CREATE INDEX "GoogleAppHandoffToken_userId_idx" ON "GoogleAppHandoffToken"("userId");

-- AddForeignKey
ALTER TABLE "GoogleAppHandoffToken" ADD CONSTRAINT "GoogleAppHandoffToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
