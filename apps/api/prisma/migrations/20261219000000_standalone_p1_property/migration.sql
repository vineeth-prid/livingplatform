-- Standalone Property P1: occupancy type on units, vacate notices.
-- Additive only: one nullable column, one new table, two enums, one enum value.

CREATE TYPE "OccupancyType" AS ENUM ('FAMILY', 'BACHELORS', 'COUPLE', 'INDIVIDUAL', 'COMPANY_LEASE');
CREATE TYPE "VacateNoticeStatus" AS ENUM ('OPEN', 'WITHDRAWN');
ALTER TYPE "NotificationEvent" ADD VALUE 'VACATE_NOTICE_RAISED';

ALTER TABLE "units" ADD COLUMN "occupancyType" "OccupancyType";

CREATE TABLE "vacate_notices" (
    "id" TEXT NOT NULL,
    "communityId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "residentUnitId" TEXT NOT NULL,
    "raisedById" TEXT NOT NULL,
    "intendedMoveOutDate" TIMESTAMP(3) NOT NULL,
    "reason" TEXT,
    "status" "VacateNoticeStatus" NOT NULL DEFAULT 'OPEN',
    "withdrawnAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "vacate_notices_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "vacate_notices_communityId_status_idx" ON "vacate_notices"("communityId", "status");
CREATE INDEX "vacate_notices_residentUnitId_idx" ON "vacate_notices"("residentUnitId");
-- One open notice per occupancy; withdrawn ones stay as history.
CREATE UNIQUE INDEX "vacate_notices_one_open_per_occupancy"
  ON "vacate_notices"("residentUnitId") WHERE "status" = 'OPEN';

ALTER TABLE "vacate_notices" ADD CONSTRAINT "vacate_notices_communityId_fkey" FOREIGN KEY ("communityId") REFERENCES "communities"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vacate_notices" ADD CONSTRAINT "vacate_notices_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vacate_notices" ADD CONSTRAINT "vacate_notices_residentUnitId_fkey" FOREIGN KEY ("residentUnitId") REFERENCES "resident_units"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── RLS backstop (P1-11) ─────────────────────────────────────────────────────
-- Same inert-until-FORCEd posture as 20260727000000_tenant_rls; listed in
-- prisma/rls/ACTIVATE.sql.
ALTER TABLE "vacate_notices" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "vacate_notices"
  USING (
    coalesce(current_setting('app.bypass_rls', true), 'off') = 'on'
    OR EXISTS (
      SELECT 1 FROM "communities" c
      WHERE c.id = "vacate_notices"."communityId"
        AND c."tenantId" = current_setting('app.tenant_id', true)
    )
  )
  WITH CHECK (
    coalesce(current_setting('app.bypass_rls', true), 'off') = 'on'
    OR EXISTS (
      SELECT 1 FROM "communities" c
      WHERE c.id = "vacate_notices"."communityId"
        AND c."tenantId" = current_setting('app.tenant_id', true)
    )
  );
