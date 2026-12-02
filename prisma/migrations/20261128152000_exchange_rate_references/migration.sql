ALTER TABLE "ExchangeRequest" ADD COLUMN "exchangeRateId" UUID;

CREATE UNIQUE INDEX "ExchangeRequest_exchangeRateId_key" ON "ExchangeRequest"("exchangeRateId");

ALTER TABLE "ExchangeRequest" ADD CONSTRAINT "ExchangeRequest_exchangeRateId_fkey" FOREIGN KEY ("exchangeRateId") REFERENCES "ExchangeRate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
