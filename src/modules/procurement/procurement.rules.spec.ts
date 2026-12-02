import { BadRequestException } from '@nestjs/common';
import { orderTransitions, normalizeWorkflowStatus, parseMinor, procurementCurrency, purchaseOrderTransitionWhere, quotationComparisonStatuses, quotationCreationRequestStatuses, quotationExpiry, quotationTransitionWhere, quotationTransitions, QuotationListQueryDto, relativeSupplierPriceScore, supplierDisputeStatusWhere, supplierDisputeTransitions, supplierEventDate, supplierQualityScore, supplierStatusWhere, supplierTransitions, verificationDocumentStatusWhere } from './procurement.module';
import { validate } from 'class-validator';

describe('procurement workflow rules', () => {
  it('allows only documented supplier verification transitions', () => {
    expect(supplierTransitions.UNVERIFIED).toContain('PENDING_VERIFICATION');
    expect(supplierTransitions.VERIFIED).toContain('SUSPENDED');
    expect(supplierTransitions.VERIFIED).not.toContain('REJECTED');
  });

  it('keeps supplier dispute transitions explicit and terminal', () => {
    expect(supplierDisputeTransitions.OPEN).toEqual(['RESOLVED', 'CANCELLED']);
    expect(supplierDisputeTransitions.RESOLVED).toEqual([]);
  });

  it('normalizes transition input while rejecting unknown workflow states', () => {
    expect(normalizeWorkflowStatus('  verified ', supplierTransitions, 'Supplier')).toBe('VERIFIED');
    expect(normalizeWorkflowStatus(' issued ', orderTransitions, 'Purchase order')).toBe('ISSUED');
    expect(() => normalizeWorkflowStatus('made-up', quotationTransitions, 'Quotation')).toThrow(BadRequestException);
  });

  it('prevents terminal quotation and order states from moving again', () => {
    expect(quotationTransitions.CANCELLED).toEqual([]);
    expect(quotationTransitions.REJECTED).toEqual([]);
    expect(orderTransitions.FULFILLED).toEqual([]);
    expect(orderTransitions.CANCELLED).toEqual([]);
  });

  it('uses stale-state compare-and-set predicates for procurement transitions', () => {
    expect(quotationTransitionWhere('quote-1', 'SUBMITTED', 3)).toEqual({ id: 'quote-1', status: 'SUBMITTED', version: 3 });
    expect(purchaseOrderTransitionWhere('po-1', 'SUBMITTED')).toEqual({ id: 'po-1', status: 'SUBMITTED' });
    expect(supplierStatusWhere('supplier-1', 'PENDING_VERIFICATION')).toEqual({ id: 'supplier-1', verificationStatus: 'PENDING_VERIFICATION' });
    expect(verificationDocumentStatusWhere('doc-1', 'PENDING')).toEqual({ id: 'doc-1', status: 'PENDING' });
    expect(supplierDisputeStatusWhere('dispute-1', 'OPEN')).toEqual({ id: 'dispute-1', status: 'OPEN' });
  });

  it('restricts quotation creation and comparison to active workflow states', () => {
    expect(quotationCreationRequestStatuses).toEqual(['SOURCING_IN_PROGRESS', 'QUOTATIONS_AVAILABLE']);
    expect(quotationComparisonStatuses).toEqual(['SUBMITTED', 'APPROVED']);
    expect(quotationComparisonStatuses).not.toContain('REJECTED' as never);
  });

  it('parses safe decimal-string minor units and rejects malformed values', () => {
    expect(parseMinor('9007199254740993', 'totalMinor')).toBe(9007199254740993n);
    expect(parseMinor('1', 'unitPriceMinor', true)).toBe(1n);
    expect(() => parseMinor('0', 'unitPriceMinor', true)).toThrow('must be positive');
    expect(() => parseMinor('-1', 'totalMinor')).toThrow(BadRequestException);
    expect(() => parseMinor('12.5', 'totalMinor')).toThrow(BadRequestException);
    expect(() => parseMinor('abc', 'totalMinor')).toThrow(BadRequestException);
    expect(() => parseMinor('9223372036854775808', 'totalMinor')).toThrow(BadRequestException);
  });

  it('rejects malformed quotation queue filters at the API boundary', async () => {
    const query = Object.assign(new QuotationListQueryDto(), { page: 0, pageSize: 0, currency: 'US' });
    const errors = await validate(query);
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['page', 'pageSize', 'currency']));
  });

  it('scores supplier prices only against actual same-currency catalogue evidence', () => {
    const lowest = new Map([['USD', 1000n]]);
    expect(relativeSupplierPriceScore(1000n, 'usd', lowest)).toBe(1);
    expect(relativeSupplierPriceScore(2000n, 'USD', lowest)).toBe(0.5);
    expect(relativeSupplierPriceScore(2000n, 'CNY', lowest)).toBe(0);
    expect(relativeSupplierPriceScore(null, 'USD', lowest)).toBe(0);
  });

  it('enforces supported commercial currencies and future quotation expiry', () => {
    expect(procurementCurrency(' cny ')).toBe('CNY');
    expect(() => procurementCurrency('EUR')).toThrow('TZS, CNY or USD');
    expect(quotationExpiry('2099-01-01T00:00:00.000Z')).toBeInstanceOf(Date);
    expect(() => quotationExpiry('2020-01-01T00:00:00.000Z')).toThrow('future date');
  });

  it('validates supplier performance evidence without fabricating scores or dates', () => {
    expect(supplierQualityScore('85.50')?.toString()).toBe('85.5');
    expect(supplierEventDate('2026-01-01T00:00:00.000Z')).toBeInstanceOf(Date);
    expect(() => supplierQualityScore('not-a-number')).toThrow(BadRequestException);
    expect(() => supplierQualityScore('101')).toThrow(BadRequestException);
    expect(() => supplierEventDate('not-a-date')).toThrow(BadRequestException);
  });

  it('requires positive quantified disputes to use a supported currency', () => {
    expect(() => parseMinor('0', 'amountMinor', true)).toThrow(BadRequestException);
    expect(procurementCurrency(' usd ')).toBe('USD');
    expect(() => procurementCurrency('EUR')).toThrow(BadRequestException);
  });
});
