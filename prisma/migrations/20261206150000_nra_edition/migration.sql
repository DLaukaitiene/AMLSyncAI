-- National risk assessment content stored in the database (Backoffice upload); bundled JSON stays as fallback.
CREATE TABLE "NraEdition" (
    "id" UUID NOT NULL,
    "editionId" TEXT NOT NULL,
    "memberState" CHAR(2) NOT NULL,
    "contentVersion" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "uploadedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NraEdition_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NraEdition_editionId_contentVersion_key" ON "NraEdition"("editionId", "contentVersion");
CREATE INDEX "NraEdition_memberState_createdAt_idx" ON "NraEdition"("memberState", "createdAt");
