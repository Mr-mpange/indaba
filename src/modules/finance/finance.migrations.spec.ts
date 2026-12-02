import { readFileSync } from 'fs';
import { join } from 'path';

describe('financial allocation migration controls', () => {
  it('checks in deferred receipt and invoice allocation balance guards', () => {
    const migration = readFileSync(join(process.cwd(), 'prisma/migrations/20261128240000_allocation_balance_checks/migration.sql'), 'utf8');
    expect(migration).toContain('check_allocation_balance');
    expect(migration).toContain('Receipt allocations exceed the trusted transaction amount');
    expect(migration).toContain('Invoice payment allocations exceed the invoice amount');
    expect(migration).toContain('InvoicePaymentAllocation_balance_trigger');
    expect(migration).toContain('DEFERRABLE INITIALLY DEFERRED');
    expect(migration).not.toContain('invoice_currency::text::bigint');
  });
});
