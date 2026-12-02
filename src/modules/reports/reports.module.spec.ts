import { BadRequestException } from '@nestjs/common';
import { validate } from 'class-validator';
import { isUniqueConflict, reportCurrency, ReportRangeDto, reportDates, ReportsService } from './reports.module';

describe('report date validation', () => {
  it('queues an export and audits the persisted request atomically', async () => {
    const audit = { record: jest.fn().mockResolvedValue({}) };
    const tx = {
      processingJob: { create: jest.fn().mockResolvedValue({ id: 'job-1' }) },
      reportExport: { create: jest.fn().mockResolvedValue({ id: 'report-1', status: 'QUEUED' }) },
    };
    const prisma: any = {
      processingJob: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(async (callback: (value: any) => Promise<unknown>) => callback(tx)),
    };
    const service = new ReportsService(prisma, audit as any);
    await expect(service.requestExport({ organisationId: 'org-1', userId: 'user-1' } as any, { format: 'CSV', currency: 'tzs' } as any)).resolves.toMatchObject({ id: 'report-1', idempotent: false });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'report.export_queued', resourceType: 'ReportExport', resourceId: 'report-1', metadata: expect.objectContaining({ jobId: 'job-1', format: 'CSV' }) }), tx);
  });

  it('accepts a valid inclusive range', () => {
    const result = reportDates({ from: '2026-01-01T00:00:00.000Z', to: '2026-01-31T23:59:59.000Z' });
    expect(result.from?.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('rejects invalid and reversed ranges before database access', () => {
    expect(() => reportDates({ from: 'not-a-date' })).toThrow(BadRequestException);
    expect(() => reportDates({ from: '2026-02-01', to: '2026-01-01' })).toThrow(BadRequestException);
  });

  it('recognizes a unique-key race for idempotent export recovery', () => {
    expect(isUniqueConflict({ code: 'P2002' })).toBe(true);
    expect(isUniqueConflict({ code: 'P2034' })).toBe(false);
  });

  it('restricts monetary reports to supported currencies', () => {
    expect(reportCurrency(' cny ')).toBe('CNY');
    expect(reportCurrency()).toBeUndefined();
    expect(() => reportCurrency('EUR')).toThrow(BadRequestException);
  });

  it('validates report currency format at the API boundary', async () => {
    const query = Object.assign(new ReportRangeDto(), { currency: 'US' });
    expect((await validate(query)).map(error => error.property)).toContain('currency');
  });
});
