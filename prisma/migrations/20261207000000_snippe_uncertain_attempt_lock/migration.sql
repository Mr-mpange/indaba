DROP INDEX IF EXISTS "PaymentIntent_one_active_snippe_invoice_key";
CREATE UNIQUE INDEX "PaymentIntent_one_active_snippe_invoice_key" ON "PaymentIntent"("organisationId", "invoiceId", "integrationId") WHERE "status" IN ('INITIATING', 'PENDING', 'PARTIALLY_PAID', 'RECONCILIATION_REQUIRED');
