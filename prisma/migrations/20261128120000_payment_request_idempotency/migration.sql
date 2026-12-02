ALTER TABLE "SupplierPaymentRequest" ADD COLUMN "idempotencyKey" TEXT;
ALTER TABLE "ExchangeRequest" ADD COLUMN "idempotencyKey" TEXT;

CREATE UNIQUE INDEX "SupplierPaymentRequest_organisationId_idempotencyKey_key"
ON "SupplierPaymentRequest"("organisationId", "idempotencyKey");

CREATE UNIQUE INDEX "ExchangeRequest_organisationId_idempotencyKey_key"
ON "ExchangeRequest"("organisationId", "idempotencyKey");

ALTER TABLE "ExchangeRequest" ADD COLUMN "settledAt" TIMESTAMP(3);
ALTER TABLE "ExchangeRequest" ADD COLUMN "providerReference" TEXT;
