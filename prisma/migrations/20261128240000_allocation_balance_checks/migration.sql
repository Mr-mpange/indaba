-- Keep allocation totals within the trusted financial evidence even when a
-- future import or integration writes directly through Prisma/SQL.
CREATE OR REPLACE FUNCTION "check_allocation_balance"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  allocation_id uuid;
  receipt_id uuid;
  transaction_id uuid;
  invoice_id uuid;
  total_allocated bigint;
  allowed_amount bigint;
  invoice_amount bigint;
  allocation_currency text;
  transaction_currency text;
  invoice_currency text;
BEGIN
  IF TG_TABLE_NAME = 'ReceiptAllocation' THEN
    allocation_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."id" ELSE NEW."id" END;
    receipt_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."receiptId" ELSE NEW."receiptId" END;
    transaction_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."transactionId" ELSE NEW."transactionId" END;

    SELECT "amountMinor", upper("currency") INTO allowed_amount, transaction_currency
      FROM "TrustedTransaction" WHERE "id" = transaction_id;
    SELECT upper(t."currency") INTO allocation_currency
      FROM "TrustedTransaction" t
      JOIN "ReceiptAllocation" a ON a."transactionId" = t."id"
     WHERE a."id" = allocation_id;
    IF allocation_currency IS NOT NULL AND transaction_currency IS NOT NULL AND allocation_currency <> transaction_currency THEN
      RAISE EXCEPTION 'Receipt allocation currency must match the trusted transaction'
        USING ERRCODE = '23514';
    END IF;
    SELECT COALESCE(SUM("amountMinor"), 0) INTO total_allocated
      FROM "ReceiptAllocation" WHERE "transactionId" = transaction_id;
    IF total_allocated > allowed_amount THEN
      RAISE EXCEPTION 'Receipt allocations exceed the trusted transaction amount'
        USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
  END IF;

  invoice_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."invoiceId" ELSE NEW."invoiceId" END;
  transaction_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."transactionId" ELSE NEW."transactionId" END;
  SELECT "amountMinor", upper("currency") INTO allowed_amount, transaction_currency
    FROM "TrustedTransaction" WHERE "id" = transaction_id;
  SELECT "totalMinor", upper("currency") INTO invoice_amount, invoice_currency
    FROM "Invoice" WHERE "id" = invoice_id;
  SELECT upper(i."currency") INTO allocation_currency
    FROM "Invoice" i
    JOIN "InvoicePaymentAllocation" a ON a."invoiceId" = i."id"
   WHERE a."id" = CASE WHEN TG_OP = 'DELETE' THEN OLD."id" ELSE NEW."id" END;
  IF allocation_currency IS NOT NULL AND transaction_currency IS NOT NULL AND allocation_currency <> transaction_currency THEN
    RAISE EXCEPTION 'Invoice payment allocation currency must match the trusted transaction'
      USING ERRCODE = '23514';
  END IF;
  SELECT COALESCE(SUM("amountMinor"), 0) INTO total_allocated
    FROM "InvoicePaymentAllocation" WHERE "invoiceId" = invoice_id;
  IF total_allocated > invoice_amount THEN
    RAISE EXCEPTION 'Invoice payment allocations exceed the invoice amount'
      USING ERRCODE = '23514';
  END IF;
  SELECT COALESCE(SUM("amountMinor"), 0) INTO total_allocated
    FROM "InvoicePaymentAllocation" WHERE "transactionId" = transaction_id;
  IF total_allocated > allowed_amount THEN
    RAISE EXCEPTION 'Invoice payment allocations exceed the trusted transaction amount'
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "ReceiptAllocation_balance_trigger"
AFTER INSERT OR UPDATE OR DELETE ON "ReceiptAllocation"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "check_allocation_balance"();

CREATE CONSTRAINT TRIGGER "InvoicePaymentAllocation_balance_trigger"
AFTER INSERT OR UPDATE OR DELETE ON "InvoicePaymentAllocation"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "check_allocation_balance"();
