CREATE TABLE "ShipmentFreightQuotation" (
    "id" UUID NOT NULL,
    "organisationId" UUID NOT NULL,
    "shipmentId" UUID NOT NULL,
    "requestedById" UUID NOT NULL,
    "carrier" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "totalMinor" BIGINT NOT NULL,
    "currency" TEXT NOT NULL,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUOTED',
    "terms" JSONB,
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ShipmentFreightQuotation_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ShipmentFreightQuotationHistory" (
    "id" UUID NOT NULL,
    "quotationId" UUID NOT NULL,
    "actorId" UUID,
    "fromStatus" TEXT,
    "toStatus" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ShipmentFreightQuotationHistory_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "ShipmentFreightQuotation" ADD CONSTRAINT "ShipmentFreightQuotation_currency_supported" CHECK (upper("currency") IN ('TZS', 'CNY', 'USD'));
CREATE INDEX "ShipmentFreightQuotation_organisationId_shipmentId_status_createdAt_idx" ON "ShipmentFreightQuotation"("organisationId", "shipmentId", "status", "createdAt");
CREATE INDEX "ShipmentFreightQuotationHistory_quotationId_createdAt_idx" ON "ShipmentFreightQuotationHistory"("quotationId", "createdAt");
ALTER TABLE "ShipmentFreightQuotation" ADD CONSTRAINT "ShipmentFreightQuotation_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ShipmentFreightQuotation" ADD CONSTRAINT "ShipmentFreightQuotation_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ShipmentFreightQuotationHistory" ADD CONSTRAINT "ShipmentFreightQuotationHistory_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "ShipmentFreightQuotation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
