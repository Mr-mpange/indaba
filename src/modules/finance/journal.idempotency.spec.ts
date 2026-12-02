import { ConflictException } from '@nestjs/common';
import { FinanceService } from './finance.module';
import { PaymentsService } from '../payments/payments.module';

describe('financial journal idempotency evidence', () => {
  it('rejects a finance retry when the existing reference has different totals', async () => {
    const tx = { journalEntry: { findUnique: jest.fn().mockResolvedValue({ currency: 'TZS', lines: [{ debitMinor: 99n, creditMinor: 0n }, { debitMinor: 0n, creditMinor: 99n }] }) } };
    const service = new FinanceService({} as any, {} as any);
    await expect((service as any).postBusinessJournal(tx, { organisationId: 'org-1', userId: 'user-1' }, 'INVOICE-1', 'Invoice', 'TZS', [
      { code: '1100', debitMinor: 100n, creditMinor: 0n, memo: 'receivable' },
      { code: '4000', debitMinor: 0n, creditMinor: 100n, memo: 'revenue' },
    ])).rejects.toBeInstanceOf(ConflictException);
  });

  it('reuses only matching payment journal evidence', async () => {
    const existing = { id: 'journal-1', currency: 'TZS', lines: [{ debitMinor: 100n, creditMinor: 0n }, { debitMinor: 0n, creditMinor: 100n }] };
    const tx = { journalEntry: { findUnique: jest.fn().mockResolvedValue(existing) } };
    const service = new PaymentsService({} as any, {} as any, {} as any, {} as any, {} as any, {} as any);
    await expect((service as any).postVerifiedReceiptJournal(tx, { organisationId: 'org-1', userId: 'user-1' }, 'receipt-1', 100n, 'TZS')).resolves.toBe(existing);
  });
});
