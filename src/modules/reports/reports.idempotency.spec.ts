import { validate } from 'class-validator';
import { ReportExportDto, reportExportRequestMatches } from './reports.module';

describe('report export idempotency contract', () => {
  it('accepts a bounded client idempotency key', async () => {
    const dto = Object.assign(new ReportExportDto(), { format: 'CSV', idempotencyKey: 'monthly-finance-2026-01' });
    expect(await validate(dto)).toHaveLength(0);
  });

  it('rejects an oversized idempotency key', async () => {
    const dto = Object.assign(new ReportExportDto(), { format: 'CSV', idempotencyKey: 'x'.repeat(101) });
    expect((await validate(dto)).map(error => error.property)).toContain('idempotencyKey');
  });

  it('accepts only identical format and filters for an idempotent retry', () => {
    const filters = { from: '2026-01-01', to: null, currency: 'TZS', groupBy: null };
    expect(reportExportRequestMatches({ format: 'CSV', filters }, 'CSV', filters)).toBe(true);
    expect(reportExportRequestMatches({ format: 'PDF', filters }, 'CSV', filters)).toBe(false);
    expect(reportExportRequestMatches({ format: 'CSV', filters: { ...filters, currency: 'USD' } }, 'CSV', filters)).toBe(false);
  });
});
