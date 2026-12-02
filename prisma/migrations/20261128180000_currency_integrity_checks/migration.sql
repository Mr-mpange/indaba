-- Keep the platform's supported commercial currencies invariant even when a
-- future import, worker, or administrative SQL path bypasses DTO validation.
-- upper() preserves compatibility with legacy lower-case values while making
-- the accepted set explicit.

ALTER TABLE "ApprovalPolicy"
  ADD CONSTRAINT "ApprovalPolicy_currency_supported" CHECK (upper("currency") IN ('TZS', 'CNY', 'USD'));

ALTER TABLE "SubscriptionPlan"
  ADD CONSTRAINT "SubscriptionPlan_currency_supported" CHECK (upper("currency") IN ('TZS', 'CNY', 'USD'));

ALTER TABLE "BillingRecord"
  ADD CONSTRAINT "BillingRecord_currency_supported" CHECK (upper("currency") IN ('TZS', 'CNY', 'USD'));

ALTER TABLE "SourcingRequest"
  ADD CONSTRAINT "SourcingRequest_currency_supported" CHECK (upper("currency") IN ('TZS', 'CNY', 'USD'));

ALTER TABLE "ProductRequirement"
  ADD CONSTRAINT "ProductRequirement_currency_supported" CHECK ("currency" IS NULL OR upper("currency") IN ('TZS', 'CNY', 'USD'));

ALTER TABLE "SupplierProduct"
  ADD CONSTRAINT "SupplierProduct_currency_supported" CHECK ("currency" IS NULL OR upper("currency") IN ('TZS', 'CNY', 'USD'));

ALTER TABLE "Quotation"
  ADD CONSTRAINT "Quotation_currency_supported" CHECK (upper("currency") IN ('TZS', 'CNY', 'USD'));

ALTER TABLE "PurchaseOrder"
  ADD CONSTRAINT "PurchaseOrder_currency_supported" CHECK (upper("currency") IN ('TZS', 'CNY', 'USD'));

ALTER TABLE "Warehouse"
  ADD CONSTRAINT "Warehouse_currency_supported" CHECK (upper("currency") IN ('TZS', 'CNY', 'USD'));

ALTER TABLE "WarehouseBooking"
  ADD CONSTRAINT "WarehouseBooking_currency_supported" CHECK (upper("currency") IN ('TZS', 'CNY', 'USD'));

ALTER TABLE "WarehouseEnquiry"
  ADD CONSTRAINT "WarehouseEnquiry_currency_supported" CHECK (upper("currency") IN ('TZS', 'CNY', 'USD'));

ALTER TABLE "SupplierPaymentRequest"
  ADD CONSTRAINT "SupplierPaymentRequest_currency_supported" CHECK (upper("currency") IN ('TZS', 'CNY', 'USD'));

ALTER TABLE "ExchangeRequest"
  ADD CONSTRAINT "ExchangeRequest_fromCurrency_supported" CHECK (upper("fromCurrency") IN ('TZS', 'CNY', 'USD')),
  ADD CONSTRAINT "ExchangeRequest_toCurrency_supported" CHECK (upper("toCurrency") IN ('TZS', 'CNY', 'USD'));

ALTER TABLE "ExchangeRate"
  ADD CONSTRAINT "ExchangeRate_fromCurrency_supported" CHECK (upper("fromCurrency") IN ('TZS', 'CNY', 'USD')),
  ADD CONSTRAINT "ExchangeRate_toCurrency_supported" CHECK (upper("toCurrency") IN ('TZS', 'CNY', 'USD'));

ALTER TABLE "Invoice"
  ADD CONSTRAINT "Invoice_currency_supported" CHECK (upper("currency") IN ('TZS', 'CNY', 'USD'));

ALTER TABLE "Expense"
  ADD CONSTRAINT "Expense_currency_supported" CHECK (upper("currency") IN ('TZS', 'CNY', 'USD'));

ALTER TABLE "TrustedTransaction"
  ADD CONSTRAINT "TrustedTransaction_currency_supported" CHECK (upper("currency") IN ('TZS', 'CNY', 'USD'));

ALTER TABLE "Account"
  ADD CONSTRAINT "Account_currency_supported" CHECK (upper("currency") IN ('TZS', 'CNY', 'USD'));

ALTER TABLE "JournalEntry"
  ADD CONSTRAINT "JournalEntry_currency_supported" CHECK (upper("currency") IN ('TZS', 'CNY', 'USD'));

ALTER TABLE "FinancialAdjustment"
  ADD CONSTRAINT "FinancialAdjustment_currency_supported" CHECK (upper("currency") IN ('TZS', 'CNY', 'USD'));
