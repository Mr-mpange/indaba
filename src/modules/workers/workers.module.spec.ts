import { documentExtractionClaimWhere, documentIndexClaimWhere, notificationAttemptTerminal, notificationClaimWhere, notificationDeliveryCandidates, notificationIntegrationTypes, notificationRetryBackoffMs, outboxClaimWhere, providerReference, workerCancellationWhere, workerCompletionWhere, workerFailureWhere, WorkerService } from './workers.module';

describe('report worker formats', () => {
  it('uses bounded exponential notification retry delays', () => {
    expect(notificationRetryBackoffMs(1)).toBe(5_000);
    expect(notificationRetryBackoffMs(5)).toBe(80_000);
    expect(notificationRetryBackoffMs(100)).toBe(60 * 60_000);
    expect(notificationAttemptTerminal(3)).toBe(false);
    expect(notificationAttemptTerminal(4)).toBe(true);
  });

  it('guards failure updates against a lost or cancelled worker claim', () => {
    expect(workerFailureWhere({ id: 'job-1', attempts: 2 }, 'org-1')).toEqual({ id: 'job-1', organisationId: 'org-1', status: 'RUNNING', attempts: 3 });
    expect(workerCompletionWhere({ id: 'job-1', attempts: 2 }, 'org-1')).toEqual({ id: 'job-1', organisationId: 'org-1', status: 'RUNNING', attempts: 3 });
  });

  it('guards cancellation against a concurrent worker state change', () => {
    expect(workerCancellationWhere({ id: 'job-1', status: 'RUNNING', attempts: 3 }, 'org-1')).toEqual({ id: 'job-1', organisationId: 'org-1', status: 'RUNNING', attempts: 3 });
  });

  it('requires the delivery attempt number and DELIVERING state for notification finalization', () => {
    expect(notificationClaimWhere({ id: 'notification-1', attempts: 1 }, 'org-1')).toEqual({ id: 'notification-1', organisationId: 'org-1', status: 'DELIVERING', attempts: 2 });
  });

  it('requires the observed outbox attempt for an exclusive claim', () => {
    const where = outboxClaimWhere({ id: 'event-1', attempts: 2 }, 'org-1');
    expect(where).toMatchObject({ id: 'event-1', organisationId: 'org-1', publishedAt: null, deadLetteredAt: null, attempts: 2 });
    expect(where.nextAttemptAt).toEqual(expect.objectContaining({ lte: expect.any(Date) }));
  });

  it('claims document indexing only for the current content hash', () => {
    expect(documentIndexClaimWhere('doc-1', 'org-1', 'hash-1')).toEqual({ id: 'doc-1', organisationId: 'org-1', status: 'PROCESSING', indexContentHash: 'hash-1' });
    expect(documentExtractionClaimWhere('doc-1', 'org-1', 'doc-1:version-2')).toEqual({ id: 'doc-1', organisationId: 'org-1', status: 'PROCESSING', extractionVersionKey: 'doc-1:version-2' });
  });

  function service() {
    const count = jest.fn().mockResolvedValue(2);
    const prisma = {
      customer: { count }, supplier: { count }, sourcingRequest: { count }, purchaseOrder: { count, aggregate: jest.fn().mockResolvedValue({ _sum: { totalMinor: 300n } }), groupBy: jest.fn().mockResolvedValue([]) },
      shipment: { count }, paymentReceipt: { count }, warehouseBooking: { count }, supplierPaymentRequest: { aggregate: jest.fn().mockResolvedValue({ _sum: { amountMinor: 400n } }) }, trustedTransaction: { aggregate: jest.fn().mockResolvedValue({ _sum: { amountMinor: 500n } }) }, invoice: { aggregate: jest.fn().mockResolvedValue({ _sum: { totalMinor: 600n } }) }, expense: { aggregate: jest.fn().mockResolvedValue({ _sum: { amountMinor: 700n } }) }, aiUsageRecord: { aggregate: jest.fn().mockResolvedValue({ _count: { _all: 2 }, _sum: { estimatedCostMinor: 125n, providerCostMinor: 100n, durationMs: 450 } }) },
    };
    return new WorkerService(prisma as any, {} as any, {} as any, {} as any);
  }

  it('generates a valid XLSX package payload', async () => {
    const result = await (service() as any).buildReportExport('org-1', {}, 'XLSX');
    const bytes = Buffer.from(result, 'base64');
    expect(bytes.subarray(0, 2).toString()).toBe('PK');
    expect(bytes.includes(Buffer.from('xl/workbook.xml'))).toBe(true);
  });

  it('revalidates queued report filters before database aggregation', async () => {
    await expect((service() as any).buildReportExport('org-1', { currency: 'EUR' }, 'JSON')).rejects.toThrow('Report currency must be TZS, CNY or USD');
  });

  it('generates a PDF payload with a PDF header', async () => {
    const result = await (service() as any).buildReportExport('org-1', {}, 'PDF');
    expect(Buffer.from(result, 'base64').subarray(0, 8).toString()).toBe('%PDF-1.4');
  });

  it('uses event-specific notification templates and a safe fallback', () => {
    const worker = service() as any;
    expect(worker.notificationTemplate('shipment.created', 'Shipment', 's1')).toEqual({ title: 'Shipment created', body: 'A shipment record has been created for logistics processing.' });
    expect(worker.notificationTemplate('unknown.event', 'Thing', 't1').body).toContain('unknown.event');
  });

  it('restores a document from processing when its index job is cancelled', async () => {
    const document = { updateMany: jest.fn().mockResolvedValue({ count: 1 }) };
    const tx = {
      processingJob: {
        findFirst: jest.fn().mockResolvedValue({ id: 'j1', kind: 'DOCUMENT_INDEX', status: 'RUNNING', payload: { documentId: 'd1' } }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      document,
    };
    const prisma = { $transaction: jest.fn(async (callback: any) => callback(tx)) };
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const worker = new WorkerService(prisma as any, {} as any, {} as any, audit as any);
    await worker.cancelJob('org-1', 'j1', 'user-1');
    expect(document.updateMany).toHaveBeenCalledWith({ where: { id: 'd1', organisationId: 'org-1', status: 'PROCESSING' }, data: { status: 'UPLOADED', indexContentHash: null } });
  });

  it('recovers stale claims and exposes job/notification health', async () => {
    const processingJob = { updateMany: jest.fn().mockResolvedValue({ count: 1 }), findMany: jest.fn().mockResolvedValue([]), groupBy: jest.fn().mockResolvedValue([{ status: 'RUNNING', _count: { _all: 2 } }, { status: 'DEAD_LETTER', _count: { _all: 1 } }]) };
    const outboxEvent = { groupBy: jest.fn().mockResolvedValue([{ publishedAt: null, _count: { _all: 3 } }]) };
    const notification = { groupBy: jest.fn().mockResolvedValue([{ status: 'PENDING', _count: { _all: 4 } }, { status: 'AWAITING_ACTIVATION', _count: { _all: 1 } }]) };
    const worker = new WorkerService({ processingJob, outboxEvent, notification } as any, {} as any, {} as any, {} as any);
    await expect(worker.processJobs('org-1')).resolves.toEqual({ inspected: 0, processed: 0, failed: 0 });
    expect(processingJob.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: 'RUNNING' }), data: expect.objectContaining({ status: 'RETRY_WAIT' }) }));
    await expect(worker.health('org-1')).resolves.toEqual(expect.objectContaining({ pending: 3, jobs: { pending: 0, running: 2, retryWait: 0, deadLetter: 1, completed: 0 }, notifications: { pending: 4, delivering: 0, awaitingActivation: 1, failed: 0 } }));
  });

  it('requires an explicit provider reference before external delivery can be confirmed', () => {
    expect(providerReference({ message_id: 'msg-123' })).toBe('msg-123');
    expect(providerReference({ accepted: true })).toBeNull();
    expect(providerReference({ reference: 'x'.repeat(201) })).toBeNull();
    expect(providerReference(null)).toBeNull();
  });

  it('retries activation-waiting notifications after a provider is connected', () => {
    expect(notificationDeliveryCandidates).toEqual(['PENDING', 'AWAITING_ACTIVATION']);
    expect(notificationIntegrationTypes('email')).toEqual(['EMAIL', 'EMAIL_PROVIDER']);
  });

  it('routes password reset events only to the target user and requires a public reset URL', async () => {
    const previous = process.env.APP_PUBLIC_URL; process.env.APP_PUBLIC_URL = 'https://app.example.com';
    const notification = { create: jest.fn().mockResolvedValue({ id: 'n1' }) };
    const outboxEvent = { findMany: jest.fn().mockResolvedValue([{ id: 'e1', organisationId: 'org1', eventType: 'auth.password_reset_requested', aggregateType: 'User', aggregateId: 'u1', payload: { userId: 'u1', email: 'u@example.com', resetToken: 'secret-token', expiresAt: '2030-01-01T00:00:00.000Z' }, attempts: 0 }]), updateMany: jest.fn().mockResolvedValue({ count: 1 }) };
    const tx = { notification, outboxEvent: { update: jest.fn().mockResolvedValue({}) } };
    const prisma = { outboxEvent, $transaction: jest.fn(async (callback: any) => callback(tx)) };
    try {
      await expect(new WorkerService(prisma as any, {} as any, {} as any, {} as any).processOutbox('org1')).resolves.toEqual({ inspected: 1, processed: 1, failed: 0 });
      expect(notification.create).toHaveBeenCalledWith({ data: expect.objectContaining({ userId: 'u1', channel: 'EMAIL', status: 'PENDING', body: expect.stringContaining('secret-token') }) });
    } finally { if (previous === undefined) delete process.env.APP_PUBLIC_URL; else process.env.APP_PUBLIC_URL = previous; }
  });
});
