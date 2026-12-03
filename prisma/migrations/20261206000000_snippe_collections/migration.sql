ALTER TABLE "IntegrationConfig" ADD COLUMN "providerSettings" JSONB;
ALTER TABLE "PaymentIntent" ADD COLUMN "checkoutShortUrl" TEXT;
ALTER TABLE "PaymentIntent" ADD COLUMN "paymentMethod" TEXT;
CREATE UNIQUE INDEX "PaymentIntent_one_active_snippe_invoice_key" ON "PaymentIntent"("organisationId", "invoiceId", "integrationId") WHERE "status" IN ('INITIATING', 'PENDING', 'PARTIALLY_PAID');

CREATE TABLE "SnippeWebhookEvent" (
  "id" UUID NOT NULL,
  "organisationId" UUID NOT NULL,
  "integrationId" UUID NOT NULL,
  "eventId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),
  CONSTRAINT "SnippeWebhookEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SnippeWebhookEvent_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SnippeWebhookEvent_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "IntegrationConfig"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "SnippeWebhookEvent_integrationId_eventId_key" ON "SnippeWebhookEvent"("integrationId", "eventId");
CREATE INDEX "SnippeWebhookEvent_organisationId_status_receivedAt_idx" ON "SnippeWebhookEvent"("organisationId", "status", "receivedAt");
