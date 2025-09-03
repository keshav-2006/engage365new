-- AlterTable
ALTER TABLE "public"."Lead" ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'New';

-- AlterTable
ALTER TABLE "public"."User" ADD COLUMN     "role" TEXT NOT NULL DEFAULT 'user';
