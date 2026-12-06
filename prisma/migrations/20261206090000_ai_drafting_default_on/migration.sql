-- AI drafting is on by default; firms can switch it off in Settings -> Security [6 Dec 2026].
-- No firm could use AI drafting before (no provider configured), so existing firms start on too.
ALTER TABLE "Firm" ALTER COLUMN "aiDrafting" SET DEFAULT true;
UPDATE "Firm" SET "aiDrafting" = true;
