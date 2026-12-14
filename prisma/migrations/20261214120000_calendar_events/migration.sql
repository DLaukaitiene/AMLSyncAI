-- Compliance Calendar: events added by hand (Task kind "custom").
ALTER TABLE "Task" ADD COLUMN "title" TEXT, ADD COLUMN "note" TEXT, ADD COLUMN "createdBy" UUID;
