import { BackgroundQueueService, queueFamilyForKind, queueJobId } from './background-queue.service';

describe('BackgroundQueueService', () => {
  it('maps durable job kinds to explicit queue families', () => {
    expect(queueFamilyForKind('RECEIPT_EXTRACTION')).toBe('receipt-processing');
    expect(queueFamilyForKind('DOCUMENT_EMBEDDING')).toBe('embedding-generation');
    expect(queueFamilyForKind('NOTIFICATION')).toBe('notifications');
    expect(queueFamilyForKind('INTEGRATION_SYNC')).toBe('integration-sync');
  });

  it('keeps repeated dispatches idempotent per attempt while allowing retries to run', () => {
    expect(queueJobId('job-1', 0)).toBe('processing-job:job-1:attempt:0');
    expect(queueJobId('job-1', 0)).toBe(queueJobId('job-1', 0));
    expect(queueJobId('job-1', 1)).not.toBe(queueJobId('job-1', 0));
  });

  it('fails closed without Redis instead of claiming queue activation', async () => {
    const prisma = { processingJob: { findMany: jest.fn().mockResolvedValue([{ id: 'j1', kind: 'RECEIPT_EXTRACTION' }]) } };
    const queue = new BackgroundQueueService({ get: jest.fn().mockReturnValue(undefined) } as any, prisma as any);
    await expect(queue.health()).resolves.toEqual({ configured: false, status: 'AWAITING_ACTIVATION', queue: 'mtc-global-processing' });
    await expect(queue.dispatchPending('org1')).resolves.toEqual(expect.objectContaining({ configured: false, inspected: 1, dispatched: 0, awaitingActivation: 1 }));
  });
});
