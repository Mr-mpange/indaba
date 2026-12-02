-- A provider settlement reference must identify at most one request within an organisation.
-- PostgreSQL permits multiple NULL values, so unsettled requests remain unaffected.
CREATE UNIQUE INDEX "SupplierPaymentRequest_organisationId_providerReference_key"
  ON "SupplierPaymentRequest"("organisationId", "providerReference");

CREATE UNIQUE INDEX "ExchangeRequest_organisationId_providerReference_key"
  ON "ExchangeRequest"("organisationId", "providerReference");
