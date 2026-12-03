CREATE TABLE "WhatsAppConfig" (
  "id" UUID NOT NULL,
  "organisationId" UUID NOT NULL,
  "phoneNumberId" TEXT NOT NULL,
  "businessAccountId" TEXT,
  "accessTokenEncrypted" TEXT NOT NULL,
  "appSecretEncrypted" TEXT NOT NULL,
  "verifyTokenEncrypted" TEXT NOT NULL,
  "apiVersion" TEXT NOT NULL DEFAULT 'v21.0',
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "configuredById" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WhatsAppConfig_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WhatsAppConfig_organisationId_key" ON "WhatsAppConfig"("organisationId");
CREATE UNIQUE INDEX "WhatsAppConfig_phoneNumberId_key" ON "WhatsAppConfig"("phoneNumberId");
ALTER TABLE "WhatsAppConfig" ADD CONSTRAINT "WhatsAppConfig_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WhatsAppConfig" ADD CONSTRAINT "WhatsAppConfig_configuredById_fkey" FOREIGN KEY ("configuredById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "WhatsAppContact" (
  "id" UUID NOT NULL,
  "organisationId" UUID NOT NULL,
  "waId" TEXT NOT NULL,
  "customerId" UUID,
  "consentAt" TIMESTAMP(3),
  "consentSource" TEXT,
  "optedOutAt" TIMESTAMP(3),
  "language" TEXT NOT NULL DEFAULT 'en',
  "lastInboundAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WhatsAppContact_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WhatsAppContact_organisationId_waId_key" ON "WhatsAppContact"("organisationId", "waId");
CREATE INDEX "WhatsAppContact_organisationId_customerId_idx" ON "WhatsAppContact"("organisationId", "customerId");
ALTER TABLE "WhatsAppContact" ADD CONSTRAINT "WhatsAppContact_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WhatsAppContact" ADD CONSTRAINT "WhatsAppContact_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "WhatsAppMessage" (
  "id" UUID NOT NULL,
  "organisationId" UUID NOT NULL,
  "contactId" UUID NOT NULL,
  "providerMessageId" TEXT NOT NULL,
  "idempotencyKey" TEXT,
  "direction" TEXT NOT NULL,
  "messageType" TEXT NOT NULL DEFAULT 'TEXT',
  "body" TEXT,
  "payload" JSONB,
  "status" TEXT NOT NULL DEFAULT 'RECEIVED',
  "failureReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WhatsAppMessage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WhatsAppMessage_organisationId_providerMessageId_key" ON "WhatsAppMessage"("organisationId", "providerMessageId");
CREATE UNIQUE INDEX "WhatsAppMessage_organisationId_idempotencyKey_key" ON "WhatsAppMessage"("organisationId", "idempotencyKey");
CREATE INDEX "WhatsAppMessage_organisationId_contactId_createdAt_idx" ON "WhatsAppMessage"("organisationId", "contactId", "createdAt");
CREATE INDEX "WhatsAppMessage_organisationId_status_createdAt_idx" ON "WhatsAppMessage"("organisationId", "status", "createdAt");
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "WhatsAppDeal" (
  "id" UUID NOT NULL,
  "organisationId" UUID NOT NULL,
  "contactId" UUID NOT NULL,
  "customerId" UUID,
  "status" TEXT NOT NULL DEFAULT 'NEW',
  "idempotencyKey" TEXT NOT NULL,
  "requirements" JSONB,
  "offers" JSONB,
  "acceptedPriceMinor" BIGINT,
  "currency" TEXT,
  "commercialTerms" JSONB,
  "summary" TEXT,
  "acceptedAt" TIMESTAMP(3),
  "acceptanceMessageId" TEXT,
  "orderId" UUID,
  "invoiceId" UUID,
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WhatsAppDeal_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WhatsAppDeal_organisationId_idempotencyKey_key" ON "WhatsAppDeal"("organisationId", "idempotencyKey");
CREATE INDEX "WhatsAppDeal_organisationId_status_createdAt_idx" ON "WhatsAppDeal"("organisationId", "status", "createdAt");
CREATE INDEX "WhatsAppDeal_organisationId_customerId_createdAt_idx" ON "WhatsAppDeal"("organisationId", "customerId", "createdAt");
ALTER TABLE "WhatsAppDeal" ADD CONSTRAINT "WhatsAppDeal_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WhatsAppDeal" ADD CONSTRAINT "WhatsAppDeal_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
