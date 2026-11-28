-- Training redesign: catalogue modules, role-based assignments, immutable completions
ALTER TABLE "TrainingAssignment" ALTER COLUMN "moduleId" DROP NOT NULL;
ALTER TABLE "TrainingAssignment" ADD COLUMN IF NOT EXISTS "moduleKey" TEXT,
ADD COLUMN IF NOT EXISTS "moduleVersion" INTEGER,
ADD COLUMN IF NOT EXISTS "reason" TEXT,
ADD COLUMN IF NOT EXISTS "progress" JSONB,
ADD COLUMN IF NOT EXISTS "remindedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "trainingRole" TEXT;
ALTER TABLE "Firm" ADD COLUMN IF NOT EXISTS "trainingDueDays" INTEGER NOT NULL DEFAULT 14;
ALTER TABLE "ExternalTraining" ADD COLUMN IF NOT EXISTS "mappedModuleKey" TEXT,
ADD COLUMN IF NOT EXISTS "mappedById" UUID,
ADD COLUMN IF NOT EXISTS "mappingReason" TEXT;

CREATE TABLE IF NOT EXISTS "TrainingCompletion" (
    "id" UUID NOT NULL,
    "firmId" UUID NOT NULL,
    "assignmentId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "moduleKey" TEXT NOT NULL,
    "moduleVersion" INTEGER NOT NULL,
    "moduleTitle" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "timeSpentSec" INTEGER NOT NULL,
    "score" INTEGER NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "attestationText" TEXT NOT NULL,
    "attestationName" TEXT NOT NULL,
    "countryPackVersion" INTEGER NOT NULL,
    CONSTRAINT "TrainingCompletion_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "TrainingCompletion_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "TrainingAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "TrainingCompletion_firmId_idx" ON "TrainingCompletion"("firmId");
CREATE INDEX IF NOT EXISTS "TrainingCompletion_userId_idx" ON "TrainingCompletion"("userId");
