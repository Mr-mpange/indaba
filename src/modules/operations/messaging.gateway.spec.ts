import { messageDocumentAccessWhere, MessagingGateway } from './messaging.gateway';

describe('MessagingGateway authorization boundary', () => {
  it('closes unauthenticated connections with policy violation', async () => {
    const client = { close: jest.fn(), readyState: 1 } as any;
    const gateway = new MessagingGateway({ verify: jest.fn(() => { throw new Error('bad token'); }) } as any, {} as any, {} as any, {} as any);
    await gateway.handleConnection(client, { url: '/api/v1/ws', headers: {} });
    expect(client.close).toHaveBeenCalledWith(1008, 'Authentication or messaging permission failed');
  });

  it('rejects joining a conversation the authenticated user cannot access', async () => {
    const gateway = new MessagingGateway({} as any, { conversation: { findFirst: jest.fn().mockResolvedValue(null) } } as any, {} as any, {} as any);
    const client = { mtcUser: { userId: 'u1', organisationId: 'org1', permissions: ['messaging.use'] }, conversations: new Set<string>() } as any;
    await expect(gateway.join(client, { conversationId: 'c1' })).resolves.toEqual({ event: 'error', data: { message: 'Conversation is not accessible' } });
  });

  it('requires an explicit joined conversation before sending', async () => {
    const gateway = new MessagingGateway({} as any, {} as any, {} as any, {} as any);
    const client = { mtcUser: { userId: 'u1', organisationId: 'org1', permissions: ['messaging.use'] }, conversations: new Set<string>() } as any;
    await expect(gateway.send(client, { conversationId: 'c1', message: { body: 'hello' } })).resolves.toEqual({ event: 'error', data: { message: 'Join the accessible conversation before sending' } });
  });

  it('rejects oversized WebSocket message bodies before persistence', async () => {
    const gateway = new MessagingGateway({} as any, {} as any, {} as any, {} as any);
    const client = { mtcUser: { userId: 'u1', organisationId: 'org1', permissions: ['messaging.use'] }, conversations: new Set(['c1']) } as any;
    await expect(gateway.send(client, { conversationId: 'c1', message: { body: 'x'.repeat(10_001) } })).resolves.toEqual({ event: 'error', data: { message: 'message.body exceeds the maximum length' } });
  });

  it('returns invalid message types as a protocol error instead of an unhandled exception', async () => {
    const messageCreate = jest.fn();
    const gateway = new MessagingGateway({} as any, { $transaction: jest.fn(async (callback: any) => callback({ conversation: { findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'c1' }) }, message: { create: messageCreate } })) } as any, {} as any, {} as any);
    const client = { mtcUser: { userId: 'u1', organisationId: 'org1', permissions: ['messaging.use'] }, conversations: new Set(['c1']) } as any;
    await expect(gateway.send(client, { conversationId: 'c1', message: { body: 'hello', messageType: 'SYSTEM' } })).resolves.toEqual({ event: 'error', data: { message: 'messageType must be TEXT, VOICE or FILE' } });
    expect(messageCreate).not.toHaveBeenCalled();
  });

  it('requires message attachments to use the caller document-access predicate', async () => {
    expect(messageDocumentAccessWhere('u1')).toEqual({ OR: [{ restricted: false }, { restricted: true, accessGrants: { some: { userId: 'u1', permission: { in: ['READ', 'WRITE', 'ADMIN'] } } } }] });
    const messageCreate = jest.fn();
    const gateway = new MessagingGateway({} as any, { $transaction: jest.fn(async (callback: any) => callback({ conversation: { findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'c1' }) }, document: { findMany: jest.fn().mockResolvedValue([]) }, message: { create: messageCreate } })) } as any, {} as any, {} as any);
    await expect((gateway as any).createMessage({ userId: 'u1', organisationId: 'org1' }, 'c1', { body: 'hello', attachments: JSON.stringify([{ documentId: 'doc-1' }]) })).rejects.toThrow('inaccessible');
    expect(messageCreate).not.toHaveBeenCalled();
  });
});
