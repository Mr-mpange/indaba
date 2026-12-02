CREATE TABLE "ExchangeSettlement" (
  "id" UUID NOT NULL,
  "organisationId" UUID NOT NULL,
  "exchangeRequestId" UUID NOT NULL,
  "providerReference" TEXT NOT NULL,
  "sourceAmountMinor" BIGINT NOT NULL,
  "targetAmountMinor" BIGINT NOT NULL,
  "feeMinor" BIGINT NOT NULL,
  "settledRate" DECIMAL(30,12) NOT NULL,
  "settledAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExchangeSettlement_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ExchangeSettlement_exchangeRequestId_key" ON "ExchangeSettlement"("exchangeRequestId");
CREATE UNIQUE INDEX "ExchangeSettlement_organisationId_providerReference_key" ON "ExchangeSettlement"("organisationId", "providerReference");
CREATE INDEX "ExchangeSettlement_organisationId_settledAt_idx" ON "ExchangeSettlement"("organisationId", "settledAt");
ALTER TABLE "ExchangeSettlement" ADD CONSTRAINT "ExchangeSettlement_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExchangeSettlement" ADD CONSTRAINT "ExchangeSettlement_exchangeRequestId_fkey" FOREIGN KEY ("exchangeRequestId") REFERENCES "ExchangeRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "Account" ("id", "organisationId", "code", "name", "type", "currency", "active", "updatedAt")
SELECT md5(o."id"::text || ':fx-clearing:' || c.currency)::uuid, o."id", CASE WHEN c.currency = 'TZS' THEN '2100' ELSE '2100-' || c.currency END,
       'Foreign Exchange Settlement Clearing (' || c.currency || ')', 'ASSET', c.currency, true, CURRENT_TIMESTAMP
FROM "Organisation" o
CROSS JOIN (VALUES ('TZS'), ('CNY'), ('USD')) AS c(currency)
WHERE NOT EXISTS (
  SELECT 1 FROM "Account" a WHERE a."organisationId" = o."id"
    AND a."code" = CASE WHEN c.currency = 'TZS' THEN '2100' ELSE '2100-' || c.currency END
);
