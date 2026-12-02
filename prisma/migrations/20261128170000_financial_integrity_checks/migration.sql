-- Financial values are stored as PostgreSQL BIGINT minor units. Keep invalid
-- values out even if a future write path bypasses the application service.
ALTER TABLE "SupplierPaymentRequest"
  ADD CONSTRAINT "SupplierPaymentRequest_amountMinor_positive" CHECK ("amountMinor" > 0);
ALTER TABLE "ExchangeRequest"
  ADD CONSTRAINT "ExchangeRequest_sourceAmountMinor_positive" CHECK ("sourceAmountMinor" > 0),
  ADD CONSTRAINT "ExchangeRequest_feeMinor_nonnegative" CHECK ("feeMinor" >= 0);
ALTER TABLE "ExchangeRate"
  ADD CONSTRAINT "ExchangeRate_rate_positive" CHECK ("rate" > 0),
  ADD CONSTRAINT "ExchangeRate_currencies_distinct" CHECK ("fromCurrency" <> "toCurrency");
ALTER TABLE "ExchangeSettlement"
  ADD CONSTRAINT "ExchangeSettlement_sourceAmountMinor_positive" CHECK ("sourceAmountMinor" > 0),
  ADD CONSTRAINT "ExchangeSettlement_targetAmountMinor_positive" CHECK ("targetAmountMinor" > 0),
  ADD CONSTRAINT "ExchangeSettlement_feeMinor_nonnegative" CHECK ("feeMinor" >= 0),
  ADD CONSTRAINT "ExchangeSettlement_settledRate_positive" CHECK ("settledRate" > 0);
ALTER TABLE "Invoice"
  ADD CONSTRAINT "Invoice_subtotalMinor_nonnegative" CHECK ("subtotalMinor" >= 0),
  ADD CONSTRAINT "Invoice_taxMinor_nonnegative" CHECK ("taxMinor" >= 0),
  ADD CONSTRAINT "Invoice_totalMinor_reconciles" CHECK ("totalMinor" = "subtotalMinor" + "taxMinor");
ALTER TABLE "Expense"
  ADD CONSTRAINT "Expense_amountMinor_positive" CHECK ("amountMinor" > 0);
ALTER TABLE "TrustedTransaction"
  ADD CONSTRAINT "TrustedTransaction_amountMinor_positive" CHECK ("amountMinor" > 0);
ALTER TABLE "ReceiptAllocation"
  ADD CONSTRAINT "ReceiptAllocation_amountMinor_positive" CHECK ("amountMinor" > 0);
ALTER TABLE "FinancialAdjustment"
  ADD CONSTRAINT "FinancialAdjustment_amountMinor_positive" CHECK ("amountMinor" > 0);
ALTER TABLE "InvoicePaymentAllocation"
  ADD CONSTRAINT "InvoicePaymentAllocation_amountMinor_positive" CHECK ("amountMinor" > 0);
ALTER TABLE "AccountingPeriod"
  ADD CONSTRAINT "AccountingPeriod_positive_range" CHECK ("startsAt" < "endsAt");
ALTER TABLE "JournalLine"
  ADD CONSTRAINT "JournalLine_debit_nonnegative" CHECK ("debitMinor" >= 0),
  ADD CONSTRAINT "JournalLine_credit_nonnegative" CHECK ("creditMinor" >= 0),
  ADD CONSTRAINT "JournalLine_one_sided_nonzero" CHECK (("debitMinor" > 0) <> ("creditMinor" > 0));

CREATE OR REPLACE FUNCTION "check_posted_journal_balance"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  entry_id uuid;
  entry_status text;
  line_count integer;
  total_debit bigint;
  total_credit bigint;
BEGIN
  entry_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."journalEntryId" ELSE NEW."journalEntryId" END;
  SELECT "status" INTO entry_status FROM "JournalEntry" WHERE "id" = entry_id;
  IF entry_status IS NULL OR entry_status <> 'POSTED' THEN
    RETURN NULL;
  END IF;

  SELECT COUNT(*)::integer, COALESCE(SUM("debitMinor"), 0), COALESCE(SUM("creditMinor"), 0)
    INTO line_count, total_debit, total_credit
    FROM "JournalLine" WHERE "journalEntryId" = entry_id;
  IF line_count < 2 OR total_debit <> total_credit THEN
    RAISE EXCEPTION 'Posted journal entry % must have at least two balanced lines', entry_id
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "JournalLine_posted_balance_trigger"
AFTER INSERT OR UPDATE OR DELETE ON "JournalLine"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "check_posted_journal_balance"();

CREATE CONSTRAINT TRIGGER "JournalEntry_posted_balance_trigger"
AFTER INSERT OR UPDATE OF "status" ON "JournalEntry"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "check_posted_journal_balance"();
