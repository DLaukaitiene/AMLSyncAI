CREATE TABLE IF NOT EXISTS "SourceCheck" (
    "id" UUID NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checkedBy" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "note" TEXT,
    CONSTRAINT "SourceCheck_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "SourceCheck_sourceKey_checkedAt_idx" ON "SourceCheck"("sourceKey", "checkedAt");
