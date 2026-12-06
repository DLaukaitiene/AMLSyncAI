-- AlterTable: business-wide risk assessment run details and per-answer sources
ALTER TABLE "FirmRiskAssessment" ADD COLUMN IF NOT EXISTS "readiness" TEXT,
ADD COLUMN IF NOT EXISTS "coveragePct" INTEGER,
ADD COLUMN IF NOT EXISTS "dataSnapshotAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "dataBasis" JSONB,
ADD COLUMN IF NOT EXISTS "path" TEXT,
ADD COLUMN IF NOT EXISTS "checkedById" UUID,
ADD COLUMN IF NOT EXISTS "checkedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "answerMeta" JSONB NOT NULL DEFAULT '{}';
