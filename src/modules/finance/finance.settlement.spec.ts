import { FinanceService } from './finance.module';

describe('invoice settlement workflow', () => {
  it('records lifecycle history for a partial trusted-transaction settlement', async () => {
    const invoiceHistory = jest.fn().mockResolvedValue({});
    const tx: any = {
      invoice: {
        findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'invoice-1', reference: 'INV-1', status: 'ISSUED', totalMinor: 1000n, currency: 'TZS' }),
        update: jest.fn().mockResolvedValue({}),
      },
      trustedTransaction: {
        findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'transaction-1', amountMinor: 1000n, currency: 'TZS', status: 'IMPORTED', externalReference: 'BANK-1' }),
        update: jest.fn().mockResolvedValue({}),
      },
      invoicePaymentAllocation: {
        findUnique: jest.fn().mockResolvedValue(null),
        aggregate: jest.fn()
          .mockResolvedValueOnce({ _sum: { amountMinor: 0n } })
          .mockResolvedValueOnce({ _sum: { amountMinor: 0n } }),
        create: jest.fn().mockResolvedValue({ id: 'allocation-1', amountMinor: 400n }),
        update: jest.fn().mockResolvedValue({}),
      },
      receiptAllocation: { aggregate: jest.fn().mockResolvedValue({ _sum: { amountMinor: 0n }, _count: { _all: 0 } }) },
      invoiceHistory: { create: invoiceHistory },
    };
    const prisma: any = { $transaction: jest.fn(async (callback: (value: any) => Promise<unknown>) => callback(tx)) };
    const audit = { record: jest.fn().mockResolvedValue({}) };
    const service = new FinanceService(prisma, audit as any);
    (service as any).postBusinessJournal = jest.fn().mockResolvedValue({ id: 'journal-1', lines: [] });

    await expect(service.settleInvoice({ organisationId: 'org-1', userId: 'user-1' } as any, 'invoice-1', { transactionId: 'transaction-1', amountMinor: '400' } as any)).resolves.toMatchObject({ invoiceStatus: 'ISSUED', idempotent: false });
    expect(invoiceHistory).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ invoiceId: 'invoice-1', fromStatus: 'ISSUED', toStatus: 'ISSUED', note: 'Partially settled from trusted transaction evidence', snapshot: expect.objectContaining({ amountMinor: '400', transactionId: 'transaction-1' }) }) }));
  });
});
