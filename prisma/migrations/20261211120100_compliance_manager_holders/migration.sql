-- Whoever holds the Compliance Manager appointment now has the Compliance Manager role (they keep Owner if they had it).
UPDATE "User" SET "roles" = array_append("roles", 'COMPLIANCE_MANAGER'::"Role")
WHERE NOT ('COMPLIANCE_MANAGER'::"Role" = ANY("roles"))
  AND "id" IN (SELECT "userId" FROM "Appointment" WHERE "function" = 'compliance-manager' AND "toDate" IS NULL AND "userId" IS NOT NULL);
