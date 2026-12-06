CREATE TABLE IF NOT EXISTS "InspectionExport" (
    "id" UUID NOT NULL,
    "firmId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "registerKey" TEXT,
    "periodFrom" DATE,
    "periodTo" DATE,
    "requestedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'done',
    "fileSize" INTEGER,
    CONSTRAINT "InspectionExport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "InspectionExport_firmId_idx" ON "InspectionExport"("firmId");
