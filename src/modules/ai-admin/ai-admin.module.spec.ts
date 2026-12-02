import { AiAdminService, assertSafeProviderUrl, FeatureAssignmentDto, normalizeAiFeature, normalizeProviderType, parseProviderCapabilities, providerHealthPath, providerInferenceText, providerSupportsFeature } from './ai-admin.module';
import { validate } from 'class-validator';
describe('AI provider endpoint safety', () => {
  it('allows configured local HTTP providers', () => { expect(() => assertSafeProviderUrl('http://127.0.0.1:1234')).not.toThrow(); });
  it('rejects metadata, credentials and non-http endpoints', () => {
    expect(() => assertSafeProviderUrl('http://169.254.169.254/latest/meta-data')).toThrow();
    expect(() => assertSafeProviderUrl('http://user:pass@example.com')).toThrow();
    expect(() => assertSafeProviderUrl('file:///etc/passwd')).toThrow();
    expect(() => assertSafeProviderUrl('http://10.0.0.5:11434')).toThrow();
    expect(() => assertSafeProviderUrl('http://192.168.1.10:1234')).toThrow();
    expect(() => assertSafeProviderUrl('https://provider.internal')).toThrow();
  });

  it('validates feature assignment identifiers', async () => {
    const dto = Object.assign(new FeatureAssignmentDto(), { feature: '', model: '' });
    const errors = await validate(dto);
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['feature', 'model']));
  });

  it('normalizes only executable provider types and feature keys', () => {
    expect(normalizeProviderType('ollama')).toBe('OLLAMA');
    expect(normalizeProviderType('lm-studio')).toBe('LM_STUDIO');
    expect(normalizeProviderType('gemini')).toBe('GEMINI');
    expect(normalizeAiFeature('copilot')).toBe('copilot');
    expect(normalizeAiFeature('vision')).toBe('vision');
    expect(normalizeAiFeature('embeddings')).toBe('embeddings');
    expect(normalizeAiFeature('speech_recognition')).toBe('speech_recognition');
    expect(normalizeAiFeature('translation')).toBe('translation');
    expect(normalizeAiFeature('text_generation')).toBe('text_generation');
    expect(() => normalizeProviderType('unknown-provider')).toThrow();
    expect(() => normalizeAiFeature('arbitrary_sql')).toThrow();
  });

  it('selects the native health endpoint for each provider protocol', () => {
    expect(providerHealthPath('OLLAMA')).toBe('/api/tags');
    expect(providerHealthPath('LM_STUDIO')).toBe('/v1/models');
    expect(providerHealthPath('GEMINI')).toBe('/models');
  });

  it('reads text from Gemini OpenAI-compatible responses', () => {
    expect(providerInferenceText({ choices: [{ message: { content: 'ready' } }] }, 'GEMINI')).toBe('ready');
    expect(providerInferenceText({ choices: [{ message: { content: [{ type: 'text', text: 'ready' }] } }] }, 'GEMINI')).toBe('ready');
    expect(providerInferenceText({ choices: [] }, 'GEMINI')).toBe('');
  });

  it('validates explicit provider capabilities and rejects incompatible assignments', () => {
    expect(parseProviderCapabilities('["vision", "embeddings"]')).toEqual(['vision', 'embeddings']);
    expect(providerSupportsFeature(['vision'], 'vision')).toBe(true);
    expect(providerSupportsFeature(['vision'], 'embeddings')).toBe(false);
    expect(providerSupportsFeature({ vision: false }, 'vision')).toBe(false);
    expect(providerSupportsFeature(undefined, 'embeddings')).toBe(true);
    expect(() => parseProviderCapabilities('{"vision":"yes"}')).toThrow(/boolean/);
  });

  it('allows feature assignment after a provider passes connectivity', async () => {
    const prisma: any = {
      aiProviderConfig: { findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'provider-1', status: 'CONNECTED' }) },
      aiFeatureAssignment: { upsert: jest.fn().mockResolvedValue({ id: 'assignment-1' }) },
    };
    prisma.$transaction = jest.fn(async (callback: (value: any) => Promise<unknown>) => callback(prisma));
    const audit = { record: jest.fn().mockResolvedValue({}) };
    const service = new AiAdminService(prisma as any, {} as any, audit as any);
    const dto = Object.assign(new FeatureAssignmentDto(), { feature: 'copilot', model: 'model-1' });
    await expect(service.assignFeature({ organisationId: 'org-1', userId: 'user-1', permissions: [] } as any, 'provider-1', dto)).resolves.toEqual({ id: 'assignment-1' });
  });

  it('blocks an assignment contradicted by provider capability metadata', async () => {
    const prisma: any = {
      aiProviderConfig: { findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'provider-1', status: 'CONNECTED', capabilities: ['vision'] }) },
      aiFeatureAssignment: { upsert: jest.fn() },
    };
    prisma.$transaction = jest.fn(async (callback: (value: any) => Promise<unknown>) => callback(prisma));
    const service = new AiAdminService(prisma as any, {} as any, { record: jest.fn() } as any);
    const dto = Object.assign(new FeatureAssignmentDto(), { feature: 'embeddings', model: 'embed-1' });
    await expect(service.assignFeature({ organisationId: 'org-1', userId: 'user-1', permissions: [] } as any, 'provider-1', dto)).rejects.toThrow(/capability/);
    expect(prisma.aiFeatureAssignment.upsert).not.toHaveBeenCalled();
  });

  it('restores a provider to connected after verifiable inference', async () => {
    const update = jest.fn().mockResolvedValue({});
    const prisma: any = {
      aiProviderConfig: { findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'provider-1', name: 'local', providerType: 'OLLAMA', baseUrl: 'http://127.0.0.1:11434', model: 'llama3', apiKeyEncrypted: null }) },
      aiUsageRecord: { create: jest.fn().mockResolvedValue({}) },
      $transaction: jest.fn(async (callback: (value: any) => Promise<unknown>) => callback(prisma)),
    };
    prisma.aiProviderConfig.update = update;
    const audit = { record: jest.fn().mockResolvedValue({}) };
    const service = new AiAdminService(prisma as any, {} as any, audit as any);
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ response: 'MTC_INFERENCE_OK' }) }) as any;
    await expect(service.testInference({ organisationId: 'org-1', userId: 'user-1' } as any, 'provider-1')).resolves.toMatchObject({ status: 'SUCCEEDED' });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'CONNECTED', lastError: null }) }));
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'ai_provider.inference_tested', resourceId: 'provider-1', metadata: expect.objectContaining({ status: 'SUCCEEDED' }) }), prisma);
    global.fetch = originalFetch;
  });

  it('verifies Gemini through the OpenAI-compatible endpoint and accepts its message content', async () => {
    const update = jest.fn().mockResolvedValue({});
    const prisma: any = {
      aiProviderConfig: { findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'gemini-1', name: 'Gemini', providerType: 'GEMINI', baseUrl: 'http://127.0.0.1/v1beta/openai', model: 'gemini-3.1-flash-lite', apiKeyEncrypted: 'encrypted-key' }), update },
      aiUsageRecord: { create: jest.fn().mockResolvedValue({}) },
      $transaction: jest.fn(async (callback: (value: any) => Promise<unknown>) => callback(prisma)),
    };
    const service = new AiAdminService(prisma as any, { decrypt: () => 'test-gemini-key' } as any, { record: jest.fn().mockResolvedValue({}) } as any);
    const originalFetch = global.fetch;
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ choices: [{ message: { content: 'READY' } }] }) });
    global.fetch = fetchMock as any;
    await expect(service.testInference({ organisationId: 'org-1', userId: 'user-1' } as any, 'gemini-1')).resolves.toMatchObject({ status: 'SUCCEEDED', error: null });
    expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1/v1beta/openai/chat/completions', expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer test-gemini-key' }), body: expect.stringContaining('"reasoning_effort":"minimal"') }));
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'CONNECTED', lastInferenceError: null }) }));
    global.fetch = originalFetch;
  });

  it('uses Ollama tags for connectivity checks', async () => {
    const update = jest.fn().mockResolvedValue({});
    const prisma: any = {
      aiProviderConfig: {
        findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'provider-1', providerType: 'OLLAMA', baseUrl: 'http://127.0.0.1:11434', apiKeyEncrypted: null }),
        update,
      },
    };
    prisma.$transaction = jest.fn(async (callback: (value: any) => Promise<unknown>) => callback(prisma));
    const audit = { record: jest.fn().mockResolvedValue({}) };
    const service = new AiAdminService(prisma as any, {} as any, audit as any);
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({ ok: true }) as any;
    await expect(service.test({ organisationId: 'org-1', userId: 'user-1' } as any, 'provider-1')).resolves.toMatchObject({ status: 'CONNECTED' });
    expect(global.fetch).toHaveBeenCalledWith('http://127.0.0.1:11434/api/tags', expect.any(Object));
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'ai_provider.health_checked' }), prisma);
    global.fetch = originalFetch;
  });

  it('records degraded state when a provider returns an empty inference response', async () => {
    const update = jest.fn().mockResolvedValue({});
    const usage = jest.fn().mockResolvedValue({});
    const prisma: any = {
      aiProviderConfig: { findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'provider-1', name: 'local', providerType: 'OLLAMA', baseUrl: 'http://127.0.0.1:11434', model: 'llama3', apiKeyEncrypted: null }), update },
      aiUsageRecord: { create: usage },
      $transaction: jest.fn(async (callback: (value: any) => Promise<unknown>) => callback(prisma)),
    };
    const audit = { record: jest.fn().mockResolvedValue({}) };
    const service = new AiAdminService(prisma as any, {} as any, audit as any);
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ response: '' }) }) as any;
    await expect(service.testInference({ organisationId: 'org-1', userId: 'user-1' } as any, 'provider-1')).resolves.toMatchObject({ status: 'FAILED' });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'DEGRADED', lastInferenceError: expect.stringContaining('empty response') }) }));
    expect(usage).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ feature: 'provider_inference_test', status: 'FAILED', error: expect.stringContaining('empty response') }) }));
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'ai_provider.inference_tested', resourceId: 'provider-1', metadata: expect.objectContaining({ status: 'FAILED' }) }), prisma);
    global.fetch = originalFetch;
  });

  it('records failed connectivity without claiming the provider is connected', async () => {
    const update = jest.fn().mockResolvedValue({});
    const prisma: any = {
      aiProviderConfig: {
        findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'provider-1', providerType: 'OLLAMA', baseUrl: 'http://127.0.0.1:11434', apiKeyEncrypted: null }),
        update,
      },
    };
    prisma.$transaction = jest.fn(async (callback: (value: any) => Promise<unknown>) => callback(prisma));
    const audit = { record: jest.fn().mockResolvedValue({}) };
    const service = new AiAdminService(prisma as any, {} as any, audit as any);
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 503 }) as any;
    await expect(service.test({ organisationId: 'org-1', userId: 'user-1' } as any, 'provider-1')).resolves.toMatchObject({ status: 'FAILED', lastError: 'HTTP 503' });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'FAILED', lastError: 'HTTP 503' }) }));
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'ai_provider.health_checked', resourceId: 'provider-1', metadata: expect.objectContaining({ status: 'FAILED' }) }), prisma);
    global.fetch = originalFetch;
  });
});
