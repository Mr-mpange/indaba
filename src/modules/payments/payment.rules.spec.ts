import { validate } from 'class-validator';
import { ReceiptListQueryDto, ReviewReceiptDto, receiptDateRange, receiptDocumentAccessWhere, receiptProcessingClaimWhere, receiptProcessingRunningWhere, shouldRetryPaymentConflict } from './payments.module';
import { assertReceiptProcessable, assertReceiptReviewable, extractReceiptAmount, isReceiptProcessable, receiptProcessingBackoffMs, receiptProcessingFailureStatus, trustedApprovalAmount, validateTrustedReceiptEvidence } from './payment.rules';

describe('payment evidence rules', () => {
  it('builds a restricted-document access predicate for receipt operations', () => {
    expect(receiptDocumentAccessWhere('user-1')).toEqual({ OR: [{ restricted: false }, { restricted: true, accessGrants: { some: { userId: 'user-1', permission: { in: ['READ', 'WRITE', 'ADMIN'] } } } }] });
  });

  it('validates receipt queue filters and date ranges', async () => {
    const query = Object.assign(new ReceiptListQueryDto(), { page: 0, pageSize: 0, from: '2026-03-01T00:00:00.000Z', to: '2026-03-02T00:00:00.000Z', q: 'receipt' });
    expect((await validate(query)).map(error => error.property)).toEqual(expect.arrayContaining(['page', 'pageSize']));
    expect(receiptDateRange('2026-03-01T00:00:00.000Z', '2026-03-02T00:00:00.000Z')).toEqual({ gte: new Date('2026-03-01T00:00:00.000Z'), lte: new Date('2026-03-02T00:00:00.000Z') });
    expect(() => receiptDateRange('2026-03-03T00:00:00.000Z', '2026-03-02T00:00:00.000Z')).toThrow('date range');
  });
  it('requires the current organisation, attempt and status for receipt job claims', () => {
    expect(receiptProcessingClaimWhere({ id: 'job-1', attempts: 2 }, 'org-1')).toEqual({ id: 'job-1', organisationId: 'org-1', status: { in: ['PENDING', 'RETRY_WAIT'] }, attempts: 2 });
    expect(receiptProcessingRunningWhere({ id: 'job-1', attempts: 2 }, 'org-1')).toEqual({ id: 'job-1', organisationId: 'org-1', status: 'RUNNING', attempts: 3 });
  });
  it('retries bounded payment journal conflicts, including deterministic unique races', () => {
    expect(shouldRetryPaymentConflict({ code: 'P2034' }, 0)).toBe(true);
    expect(shouldRetryPaymentConflict({ code: 'P2002' }, 1)).toBe(true);
    expect(shouldRetryPaymentConflict({ code: 'P2002' }, 2)).toBe(false);
    expect(shouldRetryPaymentConflict({ code: 'P2025' }, 0)).toBe(false);
  });
  it('requires trusted allocations to reconcile to extracted amount and currency', () => {
    expect(validateTrustedReceiptEvidence({ receiptAmount: { amountMinor: 1000n, currency: 'TZS' }, allocations: [{ amountMinor: 1000n, transaction: { amountMinor: 1000n, currency: 'TZS' } }] })).toEqual({ allocated: 1000n, currency: 'TZS' });
    expect(() => validateTrustedReceiptEvidence({ receiptAmount: { amountMinor: 1000n, currency: 'TZS' }, allocations: [{ amountMinor: 900n, transaction: { amountMinor: 1000n, currency: 'TZS' } }] })).toThrow();
    expect(() => validateTrustedReceiptEvidence({ receiptAmount: null, allocations: [{ amountMinor: 0n, transaction: { amountMinor: 1000n, currency: 'TZS' } }] })).toThrow('positive');
    expect(() => validateTrustedReceiptEvidence({ receiptAmount: null, allocations: [{ amountMinor: 1100n, transaction: { amountMinor: 1000n, currency: 'TZS' } }] })).toThrow('exceeds');
  });

  it('derives approval amount from trusted allocations when extraction has no amount', () => {
    expect(trustedApprovalAmount({ receiptAmount: null, allocations: [{ amountMinor: 700n, transaction: { amountMinor: 1000n, currency: 'CNY' } }] })).toEqual({ amountMinor: 700n, currency: 'CNY' });
  });

  it('requires trusted allocations before an approval amount can be issued', () => {
    expect(() => trustedApprovalAmount({ receiptAmount: { amountMinor: 700n, currency: 'CNY' }, allocations: [] })).toThrow('At least one trusted transaction allocation');
  });

  it('does not infer evidence when extraction has no usable amount', () => {
    expect(extractReceiptAmount({ amount: '1000', currency: 'TZS' })).toBeNull();
    expect(extractReceiptAmount({ amount_minor: '1000', currency: 'tzs' })).toEqual({ amountMinor: 1000n, currency: 'TZS' });
    expect(extractReceiptAmount({ amount_minor: { value: '1000', confidence: 0.99 }, currency: { value: 'tzs', confidence: 0.99 } })).toEqual({ amountMinor: 1000n, currency: 'TZS' });
    expect(extractReceiptAmount({ amount_minor: '9223372036854775808', currency: 'TZS' })).toBeNull();
    expect(extractReceiptAmount({ amount_minor: '1000', currency: 'EUR' })).toBeNull();
    expect(extractReceiptAmount({ amount_minor: '1000', currency: ' TZS ' })).toEqual({ amountMinor: 1000n, currency: 'TZS' });
  });

  it('prevents processing finalized receipts', () => {
    expect(isReceiptProcessable('PENDING', 'PROCESSING')).toBe(true);
    expect(isReceiptProcessable('VERIFIED', 'APPROVED')).toBe(false);
    expect(() => assertReceiptProcessable('VERIFIED', 'APPROVED')).toThrow();
    expect(() => assertReceiptProcessable('REJECTED', 'REJECTED')).toThrow();
    expect(() => assertReceiptProcessable('PENDING', 'AWAITING_TRANSACTION_RECORDS')).not.toThrow();
  });

  it('prevents review transitions from non-pending or non-reviewable states', () => {
    expect(() => assertReceiptReviewable('VERIFIED', 'AWAITING_MANUAL_REVIEW')).toThrow('Only pending receipts');
    expect(() => assertReceiptReviewable('PENDING', 'PROCESSING')).toThrow('not reviewable');
    expect(() => assertReceiptReviewable('PENDING', 'AWAITING_TRANSACTION_RECORDS')).not.toThrow();
  });

  it('routes receipt persistence failures through bounded retry and dead-letter states', () => {
    expect(receiptProcessingFailureStatus(0, 5)).toBe('RETRY_WAIT');
    expect(receiptProcessingFailureStatus(4, 5)).toBe('DEAD_LETTER');
    expect(receiptProcessingBackoffMs(0)).toBe(5_000);
    expect(receiptProcessingBackoffMs(20)).toBe(60 * 60_000);
  });

  it('requires an explanation for every receipt review decision', async () => {
    const dto = Object.assign(new ReviewReceiptDto(), { decision: 'reject', note: '' });
    expect((await validate(dto)).map(error => error.property)).toContain('note');
  });
});
