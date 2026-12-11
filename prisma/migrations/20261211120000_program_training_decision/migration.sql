-- After a new AML Program version is approved, the approver decides whether staff redo "Our firm's AML Program".
ALTER TABLE "Firm" ADD COLUMN IF NOT EXISTS "programTrainingVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Firm" ADD COLUMN IF NOT EXISTS "programTrainingAskedVersion" INTEGER NOT NULL DEFAULT 0;
-- Existing firms: the AML Program in force is the version staff are trained on (no question for it).
UPDATE "Firm" f SET "programTrainingVersion" = p.v, "programTrainingAskedVersion" = p.v
FROM (SELECT "firmId", MAX("version") AS v FROM "PolicyDocument" WHERE "kind" = 'policy' AND "status" = 'IN_FORCE' GROUP BY "firmId") p
WHERE p."firmId" = f."id";
