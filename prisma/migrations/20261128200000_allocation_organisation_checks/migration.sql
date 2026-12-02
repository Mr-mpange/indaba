-- Allocation rows do not carry enough information for ordinary foreign keys
-- to enforce tenant equality across both sides of a financial match. Keep
-- cross-organisation receipt and invoice allocations impossible at the DB
-- boundary, including for direct imports and future workers.

CREATE OR REPLACE FUNCTION "check_allocation_organisation"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  receipt_organisation uuid;
  transaction_organisation uuid;
  invoice_organisation uuid;
BEGIN
  IF TG_TABLE_NAME = 'ReceiptAllocation' THEN
    SELECT "organisationId" INTO receipt_organisation
      FROM "PaymentReceipt" WHERE "id" = NEW."receiptId";
    SELECT "organisationId" INTO transaction_organisation
      FROM "TrustedTransaction" WHERE "id" = NEW."transactionId";
    IF receipt_organisation IS NOT NULL
       AND transaction_organisation IS NOT NULL
       AND receipt_organisation <> transaction_organisation THEN
      RAISE EXCEPTION 'Receipt allocation sides must belong to the same organisation'
        USING ERRCODE = '23514';
    END IF;
  ELSE
    SELECT "organisationId" INTO invoice_organisation
      FROM "Invoice" WHERE "id" = NEW."invoiceId";
    SELECT "organisationId" INTO transaction_organisation
      FROM "TrustedTransaction" WHERE "id" = NEW."transactionId";
    IF NEW."organisationId" IS NULL
       OR invoice_organisation IS NULL
       OR transaction_organisation IS NULL
       OR NEW."organisationId" <> invoice_organisation
       OR NEW."organisationId" <> transaction_organisation THEN
      RAISE EXCEPTION 'Invoice payment allocation sides must belong to the same organisation'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "ReceiptAllocation_organisation_trigger"
AFTER INSERT OR UPDATE OF "receiptId", "transactionId" ON "ReceiptAllocation"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "check_allocation_organisation"();

CREATE CONSTRAINT TRIGGER "InvoicePaymentAllocation_organisation_trigger"
AFTER INSERT OR UPDATE OF "organisationId", "invoiceId", "transactionId" ON "InvoicePaymentAllocation"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "check_allocation_organisation"();
