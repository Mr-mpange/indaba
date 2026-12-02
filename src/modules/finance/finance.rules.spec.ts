import { BadRequestException } from '@nestjs/common';
import { canFinanceTransition, expenseTransitions, invoiceTransitions } from './finance.rules';
import { adjustmentTransitions, ExpenseDto, financeCurrency, financeDocumentAccessWhere, FinancialAdjustmentDto, financialAdjustmentPostWhere, financeStatusFilter, financeStatusWhere, FinanceListQueryDto, FinanceService, InvoiceDto, normalizeFinanceTransitionStatus, safeFinanceRecord, SettleInvoiceDto, shouldRetryFinanceConflict } from './finance.module';
import { validate } from 'class-validator';

describe('finance lifecycle rules', () => {
  it('allows only valid invoice transitions', () => {
    expect(canFinanceTransition(invoiceTransitions, 'DRAFT', 'ISSUED')).toBe(true);
    expect(canFinanceTransition(invoiceTransitions, 'DRAFT', 'PAID')).toBe(false);
    expect(canFinanceTransition(invoiceTransitions, 'PAID', 'ISSUED')).toBe(false);
  });

  it('requires expense approval workflow and keeps approved expenses terminal', () => {
    expect(canFinanceTransition(expenseTransitions, 'DRAFT', 'SUBMITTED')).toBe(true);
    expect(canFinanceTransition(expenseTransitions, 'SUBMITTED', 'APPROVED')).toBe(true);
    expect(canFinanceTransition(expenseTransitions, 'APPROVED', 'REJECTED')).toBe(false);
    expect(canFinanceTransition(expenseTransitions, 'CANCELLED', 'SUBMITTED')).toBe(false);
  });

  it('rejects blank commercial fields and malformed currency codes at the API boundary', async () => {
    const invoice = Object.assign(new InvoiceDto(), { reference: '', currency: 'TZ', subtotalMinor: '1', taxMinor: '0', items: '[]' });
    const expense = Object.assign(new ExpenseDto(), { reference: '', category: '', description: '', amountMinor: '1', currency: 'US', incurredAt: '2026-01-01T00:00:00.000Z' });
    const [invoiceErrors, expenseErrors] = await Promise.all([validate(invoice), validate(expense)]);
    expect(invoiceErrors.map(error => error.property)).toEqual(expect.arrayContaining(['reference', 'currency']));
    expect(expenseErrors.map(error => error.property)).toEqual(expect.arrayContaining(['reference', 'category', 'description', 'currency']));
  });

  it('serializes financial minor units for JSON responses', () => {
    expect(safeFinanceRecord({ subtotalMinor: 10n, taxMinor: 2n, totalMinor: 12n, amountMinor: 5n })).toEqual({ subtotalMinor: '10', taxMinor: '2', totalMinor: '12', amountMinor: '5' });
  });

  it('restricts persisted invoice and expense currencies to the supported set', () => {
    expect(financeCurrency(' usd ')).toBe('USD');
    expect(() => financeCurrency('EUR')).toThrow(BadRequestException);
  });

  it('rejects unsupported currencies in financial queue filters', async () => {
    const service = new FinanceService({} as any, {} as any);
    await expect(service.invoices({ organisationId: 'org-1', userId: 'user-1' } as any, Object.assign(new FinanceListQueryDto(), { currency: 'EUR' }))).rejects.toThrow(BadRequestException);
  });

  it('rejects unknown financial lifecycle filters and normalizes valid ones', async () => {
    expect(financeStatusFilter(' issued ')).toBe('ISSUED');
    expect(() => financeStatusFilter('UNKNOWN')).toThrow('Finance status is invalid');
    const query = Object.assign(new FinanceListQueryDto(), { status: 'UNKNOWN' });
    expect((await validate(query)).map(error => error.property)).toContain('status');
  });

  it('normalizes and validates financial transition targets before mutation', () => {
    expect(normalizeFinanceTransitionStatus(' issued ', invoiceTransitions, 'Invoice')).toBe('ISSUED');
    expect(normalizeFinanceTransitionStatus(' approved ', expenseTransitions, 'Expense')).toBe('APPROVED');
    expect(() => normalizeFinanceTransitionStatus('UNKNOWN', adjustmentTransitions, 'Adjustment')).toThrow('Adjustment status is invalid');
  });

  it('requires approval before posting financial adjustments', async () => {
    expect(adjustmentTransitions.DRAFT).toContain('SUBMITTED');
    expect(adjustmentTransitions.SUBMITTED).toContain('APPROVED');
    expect(adjustmentTransitions.APPROVED).not.toContain('POSTED');
    const dto = Object.assign(new FinancialAdjustmentDto(), { reference: 'R-1', kind: 'REFUND', description: 'Customer refund', amountMinor: '100', currency: 'TZS', debitAccountCode: '4000', creditAccountCode: '1000' });
    expect(await validate(dto)).toHaveLength(0);
    expect(financialAdjustmentPostWhere('adjustment-1', 'org-1')).toEqual({ id: 'adjustment-1', organisationId: 'org-1', status: 'APPROVED', journalEntryId: null });
  });

  it('requires a trusted transaction and positive amount for invoice settlement requests', async () => {
    const dto = Object.assign(new SettleInvoiceDto(), { transactionId: '', amountMinor: '' });
    const errors = await validate(dto);
    expect(errors.map(error => error.property)).toContain('transactionId');
    expect(errors.map(error => error.property)).toContain('amountMinor');
  });

  it('builds organisation-scoped compare-and-set predicates for finance lifecycles', () => {
    expect(financeStatusWhere('invoice-1', 'org-1', 'DRAFT')).toEqual({ id: 'invoice-1', organisationId: 'org-1', status: 'DRAFT' });
    expect(financeStatusWhere('expense-1', 'org-1', 'SUBMITTED')).toEqual({ id: 'expense-1', organisationId: 'org-1', status: 'SUBMITTED' });
  });

  it('retries serializable invoice settlement conflicts only within the bounded retry window', () => {
    expect(shouldRetryFinanceConflict({ code: 'P2034' }, 0)).toBe(true);
    expect(shouldRetryFinanceConflict({ code: 'P2034' }, 1)).toBe(true);
    expect(shouldRetryFinanceConflict({ code: 'P2034' }, 2)).toBe(false);
    expect(shouldRetryFinanceConflict({ code: 'P2002' }, 0)).toBe(true);
    expect(shouldRetryFinanceConflict({ code: 'P2002' }, 2)).toBe(false);
  });

  it('requires access to a restricted receipt document before attaching it to an expense', () => {
    expect(financeDocumentAccessWhere('user-1')).toEqual({ OR: [{ restricted: false }, { restricted: true, accessGrants: { some: { userId: 'user-1', permission: { in: ['READ', 'WRITE', 'ADMIN'] } } } }] });
  });
});
