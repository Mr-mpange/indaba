import { allocationResult, assertAllocationRetry, parseOccurredAt } from './reconciliation.rules';
import { assertSupportedCurrency, ImportTransactionDto, isUniqueConflict, ReconciliationService, reconciliationCurrencyFilter, reconciliationReceiptAccessWhere } from './reconciliation.module';
import { validate } from 'class-validator';
describe('reconciliation allocation rules', () => {
  it('classifies partial and exact allocation using bigint minor units', () => {
    expect(allocationResult(1000n, 0n, 400n)).toEqual({ allocated: 400n, status: 'PARTIALLY_ALLOCATED' });
    expect(allocationResult(1000n, 400n, 600n)).toEqual({ allocated: 1000n, status: 'MATCHED' });
  });
  it('rejects zero and over-allocation', () => {
    expect(() => allocationResult(1000n, 0n, 0n)).toThrow();
    expect(() => allocationResult(1000n, 900n, 101n)).toThrow();
  });
  it('treats an identical allocation retry as idempotent and rejects conflicting retries', () => {
    expect(assertAllocationRetry(400n, 400n)).toBe(true);
    expect(() => assertAllocationRetry(400n, 500n)).toThrow('different amount');
  });
  it('rejects invalid transaction dates before persistence', () => {
    expect(() => parseOccurredAt('not-a-date')).toThrow();
    expect(parseOccurredAt('2026-01-02T03:04:05.000Z').toISOString()).toBe('2026-01-02T03:04:05.000Z');
  });
  it('requires non-empty source identifiers and ISO currency shape at the API boundary', async () => {
    const dto = Object.assign(new ImportTransactionDto(), { source: '', externalReference: '', amountMinor: '1', currency: 'TZ', occurredAt: '2026-01-02T03:04:05.000Z', recipientName: '' });
    const errors = await validate(dto);
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['source', 'externalReference', 'currency', 'recipientName']));
  });

  it('bounds external transaction identifiers and recognizes concurrent unique conflicts', async () => {
    const dto = Object.assign(new ImportTransactionDto(), { source: 's'.repeat(101), externalReference: 'r'.repeat(201), amountMinor: '1', currency: 'TZS', occurredAt: '2026-01-02T03:04:05.000Z', recipientName: 'ok' });
    const errors = await validate(dto);
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['source', 'externalReference']));
    expect(isUniqueConflict({ code: 'P2002' })).toBe(true);
    expect(isUniqueConflict({ code: 'P2034' })).toBe(false);
  });

  it('rejects currencies outside the supported financial set at the import boundary', () => {
    expect(assertSupportedCurrency('tzs')).toBe('TZS');
    expect(() => assertSupportedCurrency('EUR')).toThrow('TZS, CNY or USD');
  });

  it('applies the same supported-currency rule to reconciliation list filters', () => {
    expect(reconciliationCurrencyFilter(' cny ')).toBe('CNY');
    expect(reconciliationCurrencyFilter(undefined)).toBeUndefined();
    expect(() => reconciliationCurrencyFilter('EUR')).toThrow('TZS, CNY or USD');
  });

  it('requires restricted receipt access when allocating trusted transactions', () => {
    expect(reconciliationReceiptAccessWhere('user-1')).toEqual({ document: { OR: [{ restricted: false }, { restricted: true, accessGrants: { some: { userId: 'user-1', permission: { in: ['READ', 'WRITE', 'ADMIN'] } } } }] } });
  });

  it('recovers an identical receipt-allocation unique race idempotently', async () => {
    const prisma: any = {
      $transaction: jest.fn().mockRejectedValue({ code: 'P2002' }),
      receiptAllocation: { findUnique: jest.fn().mockResolvedValue({ id: 'allocation-1', amountMinor: 400n, receipt: { organisationId: 'org-1' } }) },
    };
    const service = new ReconciliationService(prisma, { record: jest.fn() } as any);
    await expect(service.allocate({ organisationId: 'org-1', userId: 'user-1' } as any, 'transaction-1', { receiptId: 'receipt-1', amountMinor: '400' })).resolves.toMatchObject({ id: 'allocation-1', amountMinor: '400', idempotent: true });
  });

  it('rejects a conflicting receipt-allocation unique race', async () => {
    const prisma: any = {
      $transaction: jest.fn().mockRejectedValue({ code: 'P2002' }),
      receiptAllocation: { findUnique: jest.fn().mockResolvedValue({ id: 'allocation-1', amountMinor: 500n, receipt: { organisationId: 'org-1' } }) },
    };
    const service = new ReconciliationService(prisma, { record: jest.fn() } as any);
    await expect(service.allocate({ organisationId: 'org-1', userId: 'user-1' } as any, 'transaction-1', { receiptId: 'receipt-1', amountMinor: '400' })).rejects.toThrow('different amount');
  });
});
