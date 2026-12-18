-- Standalone Property P2: procurement (site visits, quotations) and the Living ops desk.
-- Additive only: new tables, two nullable work_orders columns, new enum values.

-- CreateEnum
CREATE TYPE "SiteVisitStatus" AS ENUM ('SCHEDULED', 'CONFIRMED', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "QuotationStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'REVISED', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "QuotationLineKind" AS ENUM ('LABOUR', 'MATERIAL', 'OTHER');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationEvent" ADD VALUE 'INSPECTION_SCHEDULED';
ALTER TYPE "NotificationEvent" ADD VALUE 'QUOTATION_SUBMITTED';
ALTER TYPE "NotificationEvent" ADD VALUE 'APPROVAL_REQUIRED';
ALTER TYPE "NotificationEvent" ADD VALUE 'QUOTATION_DECIDED';

-- AlterEnum
ALTER TYPE "WorkEvidenceStage" ADD VALUE 'INSPECTION';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "WorkOrderEventType" ADD VALUE 'ESCALATED';
ALTER TYPE "WorkOrderEventType" ADD VALUE 'INSPECTION_SCHEDULED';
ALTER TYPE "WorkOrderEventType" ADD VALUE 'INSPECTION_DONE';
ALTER TYPE "WorkOrderEventType" ADD VALUE 'QUOTATION_SUBMITTED';
ALTER TYPE "WorkOrderEventType" ADD VALUE 'QUOTATION_ACCEPTED';

-- AlterTable
ALTER TABLE "work_orders" ADD COLUMN     "escalatedAt" TIMESTAMP(3),
ADD COLUMN     "escalatedById" TEXT;

-- CreateTable
CREATE TABLE "site_visits" (
    "id" TEXT NOT NULL,
    "communityId" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "status" "SiteVisitStatus" NOT NULL DEFAULT 'SCHEDULED',
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "confirmedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "findings" TEXT,
    "notes" TEXT,
    "scheduledById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "site_visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quotations" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "communityId" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "status" "QuotationStatus" NOT NULL DEFAULT 'SUBMITTED',
    "validUntil" TIMESTAMP(3) NOT NULL,
    "subtotal" DECIMAL(14,2) NOT NULL,
    "tax" DECIMAL(14,2) NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "notes" TEXT,
    "submittedById" TEXT NOT NULL,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quotations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quotation_lines" (
    "id" TEXT NOT NULL,
    "quotationId" TEXT NOT NULL,
    "kind" "QuotationLineKind" NOT NULL,
    "description" TEXT NOT NULL,
    "qty" DECIMAL(12,3) NOT NULL,
    "unitPrice" DECIMAL(14,2) NOT NULL,
    "taxRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "amount" DECIMAL(14,2) NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "quotation_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "site_visits_workOrderId_idx" ON "site_visits"("workOrderId");

-- CreateIndex
CREATE INDEX "site_visits_vendorId_status_idx" ON "site_visits"("vendorId", "status");

-- CreateIndex
CREATE INDEX "site_visits_communityId_idx" ON "site_visits"("communityId");

-- CreateIndex
CREATE INDEX "quotations_workOrderId_status_idx" ON "quotations"("workOrderId", "status");

-- CreateIndex
CREATE INDEX "quotations_vendorId_idx" ON "quotations"("vendorId");

-- CreateIndex
CREATE INDEX "quotations_communityId_idx" ON "quotations"("communityId");

-- CreateIndex
CREATE INDEX "quotations_status_validUntil_idx" ON "quotations"("status", "validUntil");

-- CreateIndex
CREATE UNIQUE INDEX "quotations_tenantId_number_version_key" ON "quotations"("tenantId", "number", "version");

-- CreateIndex
CREATE INDEX "quotation_lines_quotationId_idx" ON "quotation_lines"("quotationId");

-- CreateIndex
CREATE INDEX "work_orders_escalatedAt_idx" ON "work_orders"("escalatedAt");

-- AddForeignKey
ALTER TABLE "site_visits" ADD CONSTRAINT "site_visits_communityId_fkey" FOREIGN KEY ("communityId") REFERENCES "communities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_visits" ADD CONSTRAINT "site_visits_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "site_visits" ADD CONSTRAINT "site_visits_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_communityId_fkey" FOREIGN KEY ("communityId") REFERENCES "communities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotation_lines" ADD CONSTRAINT "quotation_lines_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "quotations"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ── P2-09: properties provisioned in Phase 1 get procurement; communities stay off ──
UPDATE "community_settings" s SET "procurementEnabled" = true
  FROM "communities" c
  WHERE c.id = s."communityId" AND c."operatingModel" = 'STANDALONE_PROPERTY';

-- ── RLS backstop (P2-01), inert until FORCEd; listed in prisma/rls/ACTIVATE.sql ──
ALTER TABLE "site_visits" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "site_visits"
  USING (
    coalesce(current_setting('app.bypass_rls', true), 'off') = 'on'
    OR EXISTS (SELECT 1 FROM "communities" c WHERE c.id = "site_visits"."communityId"
               AND c."tenantId" = current_setting('app.tenant_id', true))
  )
  WITH CHECK (
    coalesce(current_setting('app.bypass_rls', true), 'off') = 'on'
    OR EXISTS (SELECT 1 FROM "communities" c WHERE c.id = "site_visits"."communityId"
               AND c."tenantId" = current_setting('app.tenant_id', true))
  );

ALTER TABLE "quotations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "quotations"
  USING (
    coalesce(current_setting('app.bypass_rls', true), 'off') = 'on'
    OR EXISTS (SELECT 1 FROM "communities" c WHERE c.id = "quotations"."communityId"
               AND c."tenantId" = current_setting('app.tenant_id', true))
  )
  WITH CHECK (
    coalesce(current_setting('app.bypass_rls', true), 'off') = 'on'
    OR EXISTS (SELECT 1 FROM "communities" c WHERE c.id = "quotations"."communityId"
               AND c."tenantId" = current_setting('app.tenant_id', true))
  );

ALTER TABLE "quotation_lines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "quotation_lines"
  USING (
    coalesce(current_setting('app.bypass_rls', true), 'off') = 'on'
    OR EXISTS (SELECT 1 FROM "quotations" q JOIN "communities" c ON c.id = q."communityId"
               WHERE q.id = "quotation_lines"."quotationId"
                 AND c."tenantId" = current_setting('app.tenant_id', true))
  )
  WITH CHECK (
    coalesce(current_setting('app.bypass_rls', true), 'off') = 'on'
    OR EXISTS (SELECT 1 FROM "quotations" q JOIN "communities" c ON c.id = q."communityId"
               WHERE q.id = "quotation_lines"."quotationId"
                 AND c."tenantId" = current_setting('app.tenant_id', true))
  );
