-- Which sanctions/PEP lists each staff check used, for the result PDF.
ALTER TABLE "StaffScreening" ADD COLUMN "listsUsed" JSONB;
