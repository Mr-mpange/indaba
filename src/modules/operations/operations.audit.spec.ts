import { OperationsService } from './operations.module';

describe('operations mutation audit boundaries', () => {
  it('audits a tenant-owned notification read mutation', async () => {
    const audit = { record: jest.fn().mockResolvedValue({}) };
    const prisma: any = {
      notification: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'notification-1', status: 'READ' }),
      },
    };
    prisma.$transaction = jest.fn(async (callback: (value: any) => Promise<unknown>) => callback(prisma));
    const service = new OperationsService(prisma, audit as any, {} as any, {} as any, {} as any, {} as any, {} as any);
    await expect(service.markNotificationRead({ organisationId: 'org-1', userId: 'user-1' } as any, 'notification-1')).resolves.toMatchObject({ id: 'notification-1', status: 'READ' });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'notification.read', resourceType: 'Notification', resourceId: 'notification-1' }), prisma);
  });

  it('converts a concurrent duplicate delivery confirmation into a business error', async () => {
    const tx = {
      shipment: { findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'shipment-1', status: 'DELIVERED' }) },
      shipmentDeliveryConfirmation: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockRejectedValue({ code: 'P2002' }),
      },
    };
    const prisma: any = { $transaction: jest.fn(async (callback: (value: any) => Promise<unknown>) => callback(tx)) };
    const service = new OperationsService(prisma, { record: jest.fn() } as any, {} as any, {} as any, {} as any, {} as any, {} as any);
    await expect(service.confirmDelivery({ organisationId: 'org-1', userId: 'user-1' } as any, 'shipment-1', { receivedBy: 'Receiver' } as any)).rejects.toThrow('already been confirmed');
  });

  it('audits translation persistence while preserving the original message', async () => {
    const audit = { record: jest.fn().mockResolvedValue({}) };
    const messageUpdate = jest.fn().mockResolvedValue({});
    const prisma: any = {
      message: {
        findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'message-1', body: 'Hello', translations: null, conversation: { organisationId: 'org-1' } }),
        update: messageUpdate,
      },
      aiUsageRecord: { create: jest.fn().mockResolvedValue({}) },
    };
    prisma.$transaction = jest.fn(async (callback: (value: any) => Promise<unknown>) => callback(prisma));
    const aiUsage = { assertAllowed: jest.fn().mockResolvedValue(undefined) };
    const ai = { translate: jest.fn().mockResolvedValue({ translation: 'Habari', processing_status: 'translated', provider: 'local', model: 'model-1' }) };
    const service = new OperationsService(prisma, audit as any, {} as any, ai as any, aiUsage as any, {} as any, {} as any);
    await expect(service.translateMessage({ organisationId: 'org-1', userId: 'user-1' } as any, 'message-1', { sourceLanguage: 'en', targetLanguage: 'sw' } as any)).resolves.toMatchObject({ original: 'Hello', translation: 'Habari', targetLanguage: 'sw' });
    expect(messageUpdate).toHaveBeenCalledWith({ where: { id: 'message-1' }, data: { translations: { sw: 'Habari' } } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'message.translated', resourceType: 'Message', resourceId: 'message-1', metadata: expect.objectContaining({ sourceLanguage: 'en', targetLanguage: 'sw' }) }), prisma);
  });
});
