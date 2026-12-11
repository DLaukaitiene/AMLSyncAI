-- Compliance Manager becomes its own role, separate from Owner.
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'COMPLIANCE_MANAGER' AFTER 'OWNER';
