-- Integrity declarations: the Compliance Officer marks each new one as reviewed; no yearly due date any more.
ALTER TABLE "IntegrityDeclaration" ADD COLUMN "reviewedAt" TIMESTAMP(3), ADD COLUMN "reviewedBy" UUID;
UPDATE "Task" SET "status" = 'DONE' WHERE "kind" = 'integrity-declaration' AND "status" = 'OPEN';
