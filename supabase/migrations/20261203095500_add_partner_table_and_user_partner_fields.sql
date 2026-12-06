-- Migration: Add Partner ecosystem model and User theatreId/partnerId bindings
-- Safe & idempotent for PostgreSQL / Supabase
--
-- ROLLBACK SQL (Run manually only if reverting this migration):
--   DROP TABLE IF EXISTS "Partner";
--   ALTER TABLE "User" DROP COLUMN IF EXISTS "partnerId";
--   DROP TYPE IF EXISTS "PartnerApprovalStatus";
--   DROP TYPE IF EXISTS "PartnerCategory";
-- (Note: "User"."theatreId" is preserved because it was introduced in 20261018170000_add_theatre_id_to_users.sql)

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PartnerCategory') THEN
    CREATE TYPE "PartnerCategory" AS ENUM (
      'THEATRE_PARTNER',
      'EVENT_ORGANIZER',
      'PRODUCTION_HOUSE',
      'ENTERTAINMENT_PARTNER',
      'EVENT_MANAGEMENT'
    );
  END IF;
END$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'PartnerApprovalStatus') THEN
    CREATE TYPE "PartnerApprovalStatus" AS ENUM (
      'PENDING',
      'UNDER_REVIEW',
      'MORE_INFO_REQUIRED',
      'APPROVED',
      'REJECTED',
      'SUSPENDED'
    );
  END IF;
END$$;

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "theatreId" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "partnerId" TEXT;

CREATE TABLE IF NOT EXISTS "Partner" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT UNIQUE,
  "businessName" TEXT NOT NULL,
  "ownerName" TEXT NOT NULL,
  "email" TEXT NOT NULL UNIQUE,
  "mobile" TEXT UNIQUE,
  "category" "PartnerCategory" NOT NULL DEFAULT 'THEATRE_PARTNER',
  "status" "PartnerApprovalStatus" NOT NULL DEFAULT 'PENDING',
  "city" TEXT,
  "state" TEXT,
  "pinCode" TEXT,
  "gstNumber" TEXT,
  "panNumber" TEXT,
  "bankDetails" JSONB,
  "documents" JSONB,
  "theatreId" TEXT,
  "theatreIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "activeLocationId" TEXT,
  "rejectionReason" TEXT,
  "moreInfoRequiredText" TEXT,
  "approvedAt" TIMESTAMP(3),
  "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Partner_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

ALTER TABLE "Partner" ADD COLUMN IF NOT EXISTS "theatreIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE INDEX IF NOT EXISTS "Partner_category_idx" ON "Partner"("category");
CREATE INDEX IF NOT EXISTS "Partner_status_idx" ON "Partner"("status");
CREATE INDEX IF NOT EXISTS "Partner_mobile_idx" ON "Partner"("mobile");
