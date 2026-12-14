CREATE TABLE IF NOT EXISTS "Deal" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "firmId" UUID NOT NULL,
  "clientId" UUID NOT NULL,
  "details" TEXT NOT NULL DEFAULT '',
  "priceEUR" DECIMAL(14,2),
  "expectedFrom" DATE,
  "expectedTo" DATE,
  "goodsCategory" TEXT,
  "createdBy" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Deal_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "Deal_firmId_clientId_idx" ON "Deal"("firmId", "clientId");
ALTER TABLE "Transaction" ALTER COLUMN "matterId" DROP NOT NULL;
ALTER TABLE "Transaction" ADD COLUMN IF NOT EXISTS "dealId" UUID;
CREATE INDEX IF NOT EXISTS "Transaction_dealId_idx" ON "Transaction"("dealId");
DO $$ BEGIN
  ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
