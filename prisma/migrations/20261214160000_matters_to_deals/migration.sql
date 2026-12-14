-- Cases (matters) are replaced by deals. Each case with transactions becomes one deal per client;
-- the firm-wide "general" case is not converted, its transactions just stay unlinked. Tables are kept.
DO $$
DECLARE r RECORD; d UUID;
BEGIN
  FOR r IN
    SELECT m.id AS matter_id, m."firmId", m.title, m.details, m."createdAt", t."customerId"
    FROM "Matter" m
    JOIN "Transaction" t ON t."matterId" = m.id AND t."dealId" IS NULL
    WHERE COALESCE(m.details->>'general', '') NOT IN ('true', '1')
    GROUP BY m.id, t."customerId"
  LOOP
    d := gen_random_uuid();
    INSERT INTO "Deal" ("id", "firmId", "clientId", "details", "priceEUR", "goodsCategory", "createdAt")
    VALUES (
      d, r."firmId", r."customerId", LEFT(COALESCE(r.title, ''), 500),
      CASE WHEN regexp_replace(COALESCE(r.details->>'price', ''), '[^0-9.]', '', 'g') ~ '^[0-9]+(\.[0-9]+)?$'
           THEN LEAST(regexp_replace(r.details->>'price', '[^0-9.]', '', 'g')::numeric, 999999999999) END,
      CASE WHEN r.details->>'goodsCategory' IN ('motor-vehicle', 'aircraft', 'watercraft') THEN r.details->>'goodsCategory' END,
      r."createdAt"
    );
    UPDATE "Transaction" SET "dealId" = d WHERE "matterId" = r.matter_id AND "customerId" = r."customerId" AND "dealId" IS NULL;
  END LOOP;
END $$;
