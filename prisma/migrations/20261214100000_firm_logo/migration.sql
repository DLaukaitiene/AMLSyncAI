-- The firm's logo, shown on training certificates.
CREATE TABLE "FirmLogo" (
    "firmId" UUID NOT NULL,
    "data" BYTEA NOT NULL,
    "type" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FirmLogo_pkey" PRIMARY KEY ("firmId")
);
