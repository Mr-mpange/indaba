ALTER TABLE "WarehouseBooking" ALTER COLUMN "requestedById" DROP NOT NULL;
ALTER TABLE "WarehouseBooking" ADD COLUMN "customerId" UUID;
ALTER TABLE "WarehouseBooking" ADD COLUMN "expiresAt" TIMESTAMP(3);
ALTER TABLE "WarehouseBooking" ADD COLUMN "idempotencyKey" TEXT;
CREATE UNIQUE INDEX "WarehouseBooking_organisationId_idempotencyKey_key" ON "WarehouseBooking"("organisationId", "idempotencyKey");
ALTER TABLE "WarehouseBooking" ADD CONSTRAINT "WarehouseBooking_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Warehouse" ADD COLUMN "capacityUnit" TEXT NOT NULL DEFAULT 'SQM';
ALTER TABLE "Warehouse" ADD COLUMN "productCategories" JSONB;
ALTER TABLE "Warehouse" ADD COLUMN "specialHandling" JSONB;
ALTER TABLE "Warehouse" ADD COLUMN "restrictions" JSONB;

ALTER TABLE "Invoice" ADD COLUMN "tradeOrderId" UUID;
CREATE UNIQUE INDEX "Invoice_tradeOrderId_key" ON "Invoice"("tradeOrderId");

ALTER TABLE "Shipment" ADD COLUMN "tradeOrderId" UUID;
CREATE UNIQUE INDEX "Shipment_tradeOrderId_key" ON "Shipment"("tradeOrderId");

CREATE TABLE "TradeOrder" (
  "id" UUID NOT NULL,
  "organisationId" UUID NOT NULL,
  "customerId" UUID NOT NULL,
  "dealId" UUID NOT NULL,
  "warehouseBookingId" UUID,
  "reference" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'AWAITING_PAYMENT',
  "currency" TEXT NOT NULL,
  "totalMinor" BIGINT NOT NULL,
  "items" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TradeOrder_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TradeOrder_dealId_key" ON "TradeOrder"("dealId");
CREATE UNIQUE INDEX "TradeOrder_organisationId_reference_key" ON "TradeOrder"("organisationId", "reference");
CREATE INDEX "TradeOrder_organisationId_customerId_createdAt_idx" ON "TradeOrder"("organisationId", "customerId", "createdAt");
CREATE INDEX "TradeOrder_organisationId_status_createdAt_idx" ON "TradeOrder"("organisationId", "status", "createdAt");
ALTER TABLE "TradeOrder" ADD CONSTRAINT "TradeOrder_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TradeOrder" ADD CONSTRAINT "TradeOrder_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TradeOrder" ADD CONSTRAINT "TradeOrder_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "WhatsAppDeal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TradeOrder" ADD CONSTRAINT "TradeOrder_warehouseBookingId_fkey" FOREIGN KEY ("warehouseBookingId") REFERENCES "WarehouseBooking"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_tradeOrderId_fkey" FOREIGN KEY ("tradeOrderId") REFERENCES "TradeOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_tradeOrderId_fkey" FOREIGN KEY ("tradeOrderId") REFERENCES "TradeOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "PaymentIntent" (
  "id" UUID NOT NULL,
  "organisationId" UUID NOT NULL,
  "orderId" UUID NOT NULL,
  "invoiceId" UUID NOT NULL,
  "integrationId" UUID NOT NULL,
  "paymentReference" TEXT NOT NULL,
  "providerReference" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "amountMinor" BIGINT NOT NULL,
  "amountReceivedMinor" BIGINT NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL,
  "paymentUrl" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "confirmedAt" TIMESTAMP(3),
  "providerEvidence" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PaymentIntent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PaymentIntent_paymentReference_key" ON "PaymentIntent"("paymentReference");
CREATE INDEX "PaymentIntent_organisationId_status_expiresAt_idx" ON "PaymentIntent"("organisationId", "status", "expiresAt");
CREATE INDEX "PaymentIntent_organisationId_orderId_createdAt_idx" ON "PaymentIntent"("organisationId", "orderId", "createdAt");
CREATE INDEX "PaymentIntent_integrationId_providerReference_idx" ON "PaymentIntent"("integrationId", "providerReference");
ALTER TABLE "PaymentIntent" ADD CONSTRAINT "PaymentIntent_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PaymentIntent" ADD CONSTRAINT "PaymentIntent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "TradeOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentIntent" ADD CONSTRAINT "PaymentIntent_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PaymentIntent" ADD CONSTRAINT "PaymentIntent_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "IntegrationConfig"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "OperationalException" (
  "id" UUID NOT NULL,
  "organisationId" UUID NOT NULL,
  "workflow" TEXT NOT NULL,
  "severity" TEXT NOT NULL DEFAULT 'MEDIUM',
  "resourceType" TEXT NOT NULL,
  "resourceId" TEXT,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "assignedToId" UUID,
  "resolution" TEXT,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OperationalException_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OperationalException_organisationId_status_severity_createdAt_idx" ON "OperationalException"("organisationId", "status", "severity", "createdAt");
CREATE INDEX "OperationalException_organisationId_resourceType_resourceId_idx" ON "OperationalException"("organisationId", "resourceType", "resourceId");
ALTER TABLE "OperationalException" ADD CONSTRAINT "OperationalException_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "AiAgentExecution" (
  "id" UUID NOT NULL,
  "organisationId" UUID NOT NULL,
  "contactId" UUID,
  "sourceMessageId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'RUNNING',
  "provider" TEXT,
  "model" TEXT,
  "toolTrace" JSONB,
  "inputTokens" INTEGER,
  "outputTokens" INTEGER,
  "estimatedCostMinor" BIGINT,
  "durationMs" INTEGER,
  "error" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "AiAgentExecution_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AiAgentExecution_organisationId_createdAt_status_idx" ON "AiAgentExecution"("organisationId", "createdAt", "status");
CREATE INDEX "AiAgentExecution_organisationId_contactId_createdAt_idx" ON "AiAgentExecution"("organisationId", "contactId", "createdAt");
ALTER TABLE "AiAgentExecution" ADD CONSTRAINT "AiAgentExecution_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
