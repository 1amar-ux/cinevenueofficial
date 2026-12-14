CREATE TABLE "PartnerAccount" (
  "id" TEXT NOT NULL,
  "partnerId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "businessName" TEXT NOT NULL,
  "ownerName" TEXT NOT NULL,
  "address" TEXT,
  "username" TEXT NOT NULL,
  "dashboard" TEXT NOT NULL,
  "resourceId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "permissions" JSONB NOT NULL DEFAULT '[]',
  "forcePasswordChange" BOOLEAN NOT NULL DEFAULT true,
  "sessionVersion" INTEGER NOT NULL DEFAULT 1,
  "tempPasswordExpiresAt" TIMESTAMP(3),
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PartnerAccount_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PartnerAccount_partnerId_key" ON "PartnerAccount"("partnerId");
CREATE UNIQUE INDEX "PartnerAccount_userId_key" ON "PartnerAccount"("userId");
CREATE UNIQUE INDEX "PartnerAccount_username_key" ON "PartnerAccount"("username");
CREATE INDEX "PartnerAccount_type_status_idx" ON "PartnerAccount"("type", "status");
CREATE INDEX "PartnerAccount_resourceId_idx" ON "PartnerAccount"("resourceId");

CREATE TABLE "PartnerActivity" (
  "id" TEXT NOT NULL,
  "partnerId" TEXT NOT NULL,
  "actorId" TEXT,
  "action" TEXT NOT NULL,
  "details" JSONB,
  "ipAddress" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PartnerActivity_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PartnerActivity_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "PartnerAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "PartnerActivity_partnerId_createdAt_idx" ON "PartnerActivity"("partnerId", "createdAt");
