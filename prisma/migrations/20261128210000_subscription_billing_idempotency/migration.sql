-- Provider billing references are tenant/provider scoped evidence. Repeated
-- delivery of the same provider reference must not create a second paid
-- billing record.
CREATE UNIQUE INDEX "BillingRecord_organisationId_provider_externalReference_key"
ON "BillingRecord"("organisationId", "provider", "externalReference");
