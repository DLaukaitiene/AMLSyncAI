-- AlterTable
ALTER TABLE "Firm" ADD COLUMN IF NOT EXISTS "profession" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "CountryPackErrorReport" (
    "id" UUID NOT NULL,
    "firmId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "memberState" CHAR(2) NOT NULL,
    "fieldKey" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "source" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CountryPackErrorReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CountryPackErrorReport_status_idx" ON "CountryPackErrorReport"("status");
