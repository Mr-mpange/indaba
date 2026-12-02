import { PaymentsService } from './payments.module';

describe('payment receipt review workflow', () => {
  it('requires trusted transaction evidence before approval', async () => {
    const tx: any = {
      paymentReceipt: {
        findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'receipt-1', submittedById: 'submitter-1', status: 'PENDING', reviewState: 'AWAITING_TRANSACTION_RECORDS', extracted: { amount_minor: '1000', currency: 'TZS' } }),
        update: jest.fn(),
      },
      receiptAllocation: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const prisma: any = { $transaction: jest.fn(async (callback: (value: any) => Promise<unknown>) => callback(tx)) };
    const service = new PaymentsService(prisma, {} as any, {} as any, {} as any, {} as any, {} as any);

    await expect(service.review({ organisationId: 'org-1', userId: 'reviewer-1', permissions: ['payments.review'] } as any, 'receipt-1', { decision: 'approve', note: 'Approve' } as any)).rejects.toThrow(/trusted transaction allocation/i);
    expect(tx.paymentReceipt.update).not.toHaveBeenCalled();
  });
});
