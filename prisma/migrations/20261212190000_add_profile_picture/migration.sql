ALTER TABLE "User" ADD COLUMN "profilePicture" BYTEA;
ALTER TABLE "User" ADD COLUMN "profilePictureType" TEXT;
ALTER TABLE "User" ADD COLUMN "profilePictureUpdatedAt" TIMESTAMP(3);
