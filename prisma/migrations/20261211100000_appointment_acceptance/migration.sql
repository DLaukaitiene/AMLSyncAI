-- A new appointment is confirmed once the appointee has made their integrity declaration and accepted the role.
ALTER TABLE "Appointment" ADD COLUMN "acceptedAt" TIMESTAMP(3);
-- Appointments made before this change count as accepted.
UPDATE "Appointment" SET "acceptedAt" = "createdAt";
