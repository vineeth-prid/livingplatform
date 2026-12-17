-- Standalone Property · Phase 0 — foundations.
-- Additive only: new enums, defaulted columns. Every existing row reads
-- RESIDENTIAL_COMMUNITY / amenities ON / procurement OFF, i.e. unchanged.

CREATE TYPE "OperatingModel" AS ENUM ('RESIDENTIAL_COMMUNITY', 'STANDALONE_PROPERTY');
CREATE TYPE "WorkBillingMode" AS ENUM ('VENDOR_DIRECT', 'LIVING_MANAGED');

ALTER TABLE "communities"
  ADD COLUMN "operatingModel" "OperatingModel" NOT NULL DEFAULT 'RESIDENTIAL_COMMUNITY';
CREATE INDEX "communities_operatingModel_idx" ON "communities"("operatingModel");

ALTER TABLE "community_settings"
  ADD COLUMN "amenitiesEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "procurementEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "ownerApprovalLimit" DECIMAL(12,2),
  ADD COLUMN "billingMode" "WorkBillingMode" NOT NULL DEFAULT 'VENDOR_DIRECT';
