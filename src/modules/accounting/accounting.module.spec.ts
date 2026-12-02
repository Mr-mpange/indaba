import { BadRequestException } from '@nestjs/common';
import { AccountingService, assertJournalReversible, isSerializableConflict, normalizeAccountingCurrency, normalizeAccountType, safeJournal, validateJournalLines } from './accounting.module';

describe('double-entry journal validation', () => {
  it('accepts balanced debit and credit lines using integer minor units', () => {
    expect(validateJournalLines([{ debitMinor: 125000, creditMinor: 0 }, { debitMinor: 0, creditMinor: 125000 }])).toEqual({ debit: 125000n, credit: 125000n });
  });

  it('accepts decimal-string minor units without JavaScript number coercion', () => {
    expect(validateJournalLines([{ debitMinor: '9007199254740993', creditMinor: '0' }, { debitMinor: '0', creditMinor: '9007199254740993' }])).toEqual({ debit: 9007199254740993n, credit: 9007199254740993n });
  });

  it('rejects imbalance and lines containing both sides', () => {
    expect(() => validateJournalLines([{ debitMinor: 1, creditMinor: 0 }])).toThrow(BadRequestException);
    expect(() => validateJournalLines([{ debitMinor: 100, creditMinor: 0 }, { debitMinor: 0, creditMinor: 99 }])).toThrow(BadRequestException);
    expect(() => validateJournalLines([{ debitMinor: 1, creditMinor: 1 }])).toThrow(BadRequestException);
    expect(() => validateJournalLines([{ debitMinor: '-1', creditMinor: '0' }, { debitMinor: '0', creditMinor: '-1' }])).toThrow(BadRequestException);
    expect(() => validateJournalLines([{ debitMinor: 'not-an-amount', creditMinor: '0' }])).toThrow(BadRequestException);
  });

  it('normalizes and validates accounting currencies', () => {
    expect(normalizeAccountingCurrency(' tzs ')).toBe('TZS');
    expect(() => normalizeAccountingCurrency('TZ')).toThrow(BadRequestException);
    expect(() => normalizeAccountingCurrency('EUR')).toThrow(BadRequestException);
  });

  it('restricts chart-of-accounts types to supported ledger classes', () => {
    expect(normalizeAccountType(' revenue ')).toBe('REVENUE');
    expect(() => normalizeAccountType('CUSTOM')).toThrow('Account type');
  });

  it('serializes posted journal line amounts for JSON responses', () => {
    expect(safeJournal({ id: 'j1', lines: [{ debitMinor: 10n, creditMinor: 0n }] })).toEqual({ id: 'j1', lines: [{ debitMinor: '10', creditMinor: '0' }] });
  });

  it('recognizes database serialization conflicts for bounded retries', () => {
    expect(isSerializableConflict({ code: 'P2034' })).toBe(true);
    expect(isSerializableConflict({ code: 'P2002' })).toBe(false);
  });

  it('prevents reversing a journal entry more than once', () => {
    expect(() => assertJournalReversible('DRAFT')).toThrow('Only posted entries');
    expect(() => assertJournalReversible('POSTED', 'existing-reversal')).toThrow('already been reversed');
    expect(() => assertJournalReversible('POSTED', null, 'REV-J1')).toThrow('Reversal entries');
    expect(() => assertJournalReversible('POSTED', null)).not.toThrow();
  });

  it('checks closed periods too when preventing overlapping accounting periods', async () => {
    const existing = { id: 'period-closed', status: 'CLOSED' };
    const findFirst = jest.fn().mockResolvedValue(existing);
    const prisma = { $transaction: jest.fn(async (callback: any) => callback({ accountingPeriod: { findFirst, create: jest.fn() } })) };
    const service = new AccountingService(prisma as any, { record: jest.fn() } as any);
    await expect(service.createPeriod({ organisationId: 'org-1', userId: 'user-1' } as any, { startsAt: '2026-01-01T00:00:00.000Z', endsAt: '2026-02-01T00:00:00.000Z' })).rejects.toThrow('overlaps');
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.not.objectContaining({ status: 'OPEN' }) }));
  });
});
