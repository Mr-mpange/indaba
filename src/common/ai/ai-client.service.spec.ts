import { AiClientService } from './ai-client.service';

describe('AI client endpoint safety', () => {
  function client(url: string) {
    return new AiClientService({ get: jest.fn().mockReturnValue(url) } as any);
  }

  it('allows the configured local AI service endpoint', () => {
    expect(() => (client('http://127.0.0.1:8000') as any).serviceBase()).not.toThrow();
  });

  it('rejects metadata and private endpoints before outbound calls', () => {
    expect(() => (client('http://169.254.169.254/latest/meta-data') as any).serviceBase()).toThrow();
    expect(() => (client('http://10.0.0.8:8000') as any).serviceBase()).toThrow();
  });

  it('propagates the tenant feature assignment model to the AI service', async () => {
    const get = jest.fn((key: string) => key === 'AI_SERVICE_URL' ? 'http://127.0.0.1:8000' : undefined);
    const prisma = { aiFeatureAssignment: { findFirst: jest.fn().mockResolvedValue({ model: 'tenant-sourcing-model', provider: { providerType: 'ollama', name: 'local-ollama', baseUrl: 'http://127.0.0.1:11434', apiKeyEncrypted: 'encrypted-key', status: 'CONNECTED' } }) } };
    const service = new AiClientService({ get } as any, prisma as any, { decrypt: jest.fn().mockReturnValue('provider-secret') } as any);
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ processing_status: 'provider_unavailable', clarification_questions: [] }) } as any);
    try {
      await service.extractProductRequirement('source 100 steel bolts', { organisationId: 'org-1', feature: 'product_sourcing_extraction' });
      expect(prisma.aiFeatureAssignment.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ organisationId: 'org-1', feature: 'product_sourcing_extraction', enabled: true, provider: { status: { in: ['CONFIGURED', 'CONNECTED'] } } }) }));
      expect(fetchMock.mock.calls[0][1]).toEqual(expect.objectContaining({ headers: expect.objectContaining({ 'x-ai-model': 'tenant-sourcing-model', 'x-ai-provider-kind': 'ollama', 'x-ai-provider-name': 'local-ollama', 'x-ai-provider-url': 'http://127.0.0.1:11434', 'x-ai-provider-token': 'provider-secret' }) }));
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('fails closed when a tenant feature has no active provider assignment', async () => {
    const get = jest.fn((key: string) => key === 'AI_SERVICE_URL' ? 'http://127.0.0.1:8000' : undefined);
    const prisma = { aiFeatureAssignment: { findFirst: jest.fn().mockResolvedValue(null) } };
    const service = new AiClientService({ get } as any, prisma as any, {} as any);
    await expect(service.embed(['payment terms'], { organisationId: 'org-1', feature: 'document_embedding' })).rejects.toThrow('No active AI provider assignment');
  });

  it('fails closed when an existing assignment conflicts with provider capabilities', async () => {
    const get = jest.fn((key: string) => key === 'AI_SERVICE_URL' ? 'http://127.0.0.1:8000' : undefined);
    const prisma = { aiFeatureAssignment: { findFirst: jest.fn().mockResolvedValue({ model: 'vision-model', provider: { providerType: 'OPENAI_COMPATIBLE', name: 'text-only', baseUrl: 'https://provider.example.com', apiKeyEncrypted: null, capabilities: ['text_generation'] } }) } };
    const service = new AiClientService({ get } as any, prisma as any);
    await expect(service.extractProductRequirement('identify the product in this image', { organisationId: 'org-1', feature: 'vision' })).rejects.toThrow('does not support vision');
  });

  it('routes conversation intelligence through the tenant feature assignment', async () => {
    const get = jest.fn((key: string) => key === 'AI_SERVICE_URL' ? 'http://127.0.0.1:8000' : undefined);
    const prisma = { aiFeatureAssignment: { findFirst: jest.fn().mockResolvedValue({ model: 'conversation-model', provider: { providerType: 'ollama', name: 'local', baseUrl: 'http://127.0.0.1:11434', apiKeyEncrypted: null, status: 'CONNECTED' } }) } };
    const service = new AiClientService({ get } as any, prisma as any);
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, json: async () => ({ summary: 'Agreed delivery terms', commercial_terms: { currency: 'USD' }, action_items: [], risks: [], processing_status: 'analyzed' }) } as any);
    try {
      const result = await service.analyzeConversation([{ id: 'm1', role: 'USER', body: 'Deliver in USD', createdAt: new Date().toISOString() }], { organisationId: 'org-1', feature: 'conversation_intelligence' });
      expect(result.processing_status).toBe('analyzed');
      expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/v1/conversation-intelligence'), expect.objectContaining({ headers: expect.objectContaining({ 'x-ai-model': 'conversation-model', 'x-ai-provider-kind': 'ollama' }) }));
    } finally { fetchMock.mockRestore(); }
  });

  it('parses incremental Copilot SSE deltas and final metadata', async () => {
    const get = jest.fn((key: string) => key === 'AI_SERVICE_URL' ? 'http://127.0.0.1:8000' : key === 'AI_SERVICE_TOKEN' ? 'internal-token' : undefined);
    const service = new AiClientService({ get } as any);
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(encoder.encode('data: {"type":"start","provider":"hosted","model":"m1"}\n\n')); controller.enqueue(encoder.encode('data: {"type":"delta","delta":"Grounded "}\n\ndata: {"type":"delta","delta":"answer"}\n\n')); controller.enqueue(encoder.encode('data: {"type":"complete","processing_status":"answered"}\n\n')); controller.close(); } });
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, status: 200, body } as any);
    try {
      const events = [];
      for await (const event of service.streamCopilot('What is the status?', { records: [] })) events.push(event);
      expect(events).toEqual([{ type: 'start', provider: 'hosted', model: 'm1' }, { type: 'delta', delta: 'Grounded ' }, { type: 'delta', delta: 'answer' }, { type: 'complete', processing_status: 'answered' }]);
      expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/v1/copilot/stream'), expect.objectContaining({ method: 'POST', headers: expect.objectContaining({ 'x-ai-service-token': 'internal-token' }) }));
    } finally { fetchMock.mockRestore(); }
  });
});
