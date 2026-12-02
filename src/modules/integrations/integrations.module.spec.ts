import { IntegrationListQueryDto, IntegrationSyncRunQueryDto, IntegrationWebhookDto, IntegrationsService, assertIntegrationRetryable, integrationSyncRetryWhere, normalizeIntegrationType, parseProviderMinor, providerSettlementWhere, safeIntegration, verifyWebhookSignature } from './integrations.module';
import { createHmac } from 'crypto';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';

describe('integration webhook signatures', () => {
  const secret = 'integration-secret';
  const payload = '{"event":"transaction.updated"}';
  const signature = `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`;

  it('accepts the exact HMAC signature for the exact payload', () => {
    expect(verifyWebhookSignature(secret, payload, signature)).toBe(true);
  });

  it('rejects tampered payloads and malformed signatures', () => {
    expect(verifyWebhookSignature(secret, '{"event":"transaction.created"}', signature)).toBe(false);
    expect(verifyWebhookSignature(secret, payload, 'sha256=bad')).toBe(false);
  });

  it('redacts encrypted credentials from integration responses', () => {
    const safe = safeIntegration({ id: 'i1', credentialsEncrypted: 'ciphertext', webhookSecretEncrypted: 'secret', status: 'CONFIGURED' });
    expect(safe).not.toHaveProperty('credentialsEncrypted');
    expect(safe).not.toHaveProperty('webhookSecretEncrypted');
    expect(safe.hasCredentials).toBe(true);
    expect(safe.hasWebhookSecret).toBe(true);
  });

  it('validates integration queue pagination', async () => {
    const query = Object.assign(new IntegrationListQueryDto(), { page: 0, pageSize: 0 });
    const errors = await validate(query);
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['page', 'pageSize']));
  });

  it('normalizes integration types for provider and notification matching', () => {
    expect(normalizeIntegrationType(' sms-provider ')).toBe('SMS_PROVIDER');
    expect(() => normalizeIntegrationType('')).toThrow();
    expect(() => normalizeIntegrationType('bad type')).toThrow();
  });

  it('allows bounded retries only for failed or activation-blocked sync runs', () => {
    expect(assertIntegrationRetryable('FAILED', 0)).toBeUndefined();
    expect(assertIntegrationRetryable('AWAITING_ACTIVATION', 4)).toBeUndefined();
    expect(() => assertIntegrationRetryable('COMPLETED', 0)).toThrow(/cannot be retried/);
    expect(() => assertIntegrationRetryable('FAILED', 5)).toThrow(/retry limit/);
  });

  it('builds a compare-and-set predicate for a sync retry', () => {
    expect(integrationSyncRetryWhere('run-1', 'FAILED', 2)).toEqual({ id: 'run-1', status: 'FAILED', attempts: 2 });
  });

  it('builds an approved-only provider settlement predicate', () => {
    expect(providerSettlementWhere('payment-1', 'org-1')).toEqual({ id: 'payment-1', organisationId: 'org-1', status: 'APPROVED', providerReference: null });
  });

  it('accepts only bounded non-negative integer provider amounts', () => {
    expect(parseProviderMinor('00125', 'feeMinor')).toBe(125n);
    expect(parseProviderMinor(25, 'feeMinor')).toBe(25n);
    expect(() => parseProviderMinor('-1', 'feeMinor')).toThrow(/non-negative integer/);
    expect(() => parseProviderMinor('1.5', 'feeMinor')).toThrow(/non-negative integer/);
    expect(() => parseProviderMinor('9'.repeat(31), 'feeMinor')).toThrow(/range/);
    expect(() => parseProviderMinor(Number.MAX_SAFE_INTEGER + 1, 'feeMinor')).toThrow(/non-negative integer/);
  });

  it('validates sync-run queue pagination', async () => {
    const query = Object.assign(new IntegrationSyncRunQueryDto(), { page: 0, pageSize: 0 });
    const errors = await validate(query);
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['page', 'pageSize']));
  });

  it('preserves activation when editing an integration without resubmitting credentials', async () => {
    const prisma: any = {
      integrationConfig: {
        findUnique: jest.fn().mockResolvedValue({ credentialsEncrypted: 'existing-secret' }),
        upsert: jest.fn().mockResolvedValue({ id: 'integration-1', credentialsEncrypted: 'existing-secret', status: 'CONFIGURED', integrationType: 'EMAIL_PROVIDER' }),
      },
    };
    prisma.$transaction = jest.fn(async (callback: (value: any) => Promise<unknown>) => callback(prisma));
    const service = new IntegrationsService(prisma, { encrypt: jest.fn() } as any, { record: jest.fn() } as any, {} as any);
    await service.configure({ organisationId: 'org-1', userId: 'user-1' } as any, { name: 'mail', integrationType: 'email-provider', baseUrl: 'https://mail.example.com' });
    expect(prisma.integrationConfig.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: expect.objectContaining({ status: 'CONFIGURED', integrationType: 'EMAIL_PROVIDER' }) }));
    expect(prisma.integrationConfig.upsert.mock.calls[0][0].update).not.toHaveProperty('credentialsEncrypted');
  });

  it('keeps integrations awaiting activation when credentials are unavailable', async () => {
    const prisma: any = {
      integrationConfig: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({ id: 'integration-2', credentialsEncrypted: null, webhookSecretEncrypted: null, status: 'AWAITING_ACTIVATION', integrationType: 'BANK' }),
      },
    };
    prisma.$transaction = jest.fn(async (callback: (value: any) => Promise<unknown>) => callback(prisma));
    const service = new IntegrationsService(prisma, {} as any, { record: jest.fn() } as any, {} as any);
    await expect(service.configure({ organisationId: 'org-1', userId: 'user-1' } as any, { name: 'bank', integrationType: 'bank', baseUrl: 'https://bank.example.com' })).resolves.toMatchObject({ status: 'AWAITING_ACTIVATION', hasCredentials: false });
    expect(prisma.integrationConfig.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ status: 'AWAITING_ACTIVATION', credentialsEncrypted: null }) }));
  });

  it('audits credential-free connection tests without claiming connectivity', async () => {
    const update = jest.fn().mockResolvedValue({});
    const prisma: any = {
      integrationConfig: { findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'integration-3', baseUrl: 'https://bank.example.com', credentialsEncrypted: null }), update },
    };
    prisma.$transaction = jest.fn(async (callback: (value: any) => Promise<unknown>) => callback(prisma));
    const audit = { record: jest.fn().mockResolvedValue({}) };
    const service = new IntegrationsService(prisma, {} as any, audit as any, {} as any);
    await expect(service.test({ organisationId: 'org-1', userId: 'user-1' } as any, 'integration-3')).resolves.toMatchObject({ status: 'AWAITING_ACTIVATION' });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'AWAITING_ACTIVATION' }) }));
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'integration.connection_tested', metadata: expect.objectContaining({ status: 'AWAITING_ACTIVATION' }) }), prisma);
  });

  it('does not fabricate a sync when no authorized adapter is registered', async () => {
    const create = jest.fn().mockResolvedValue({ id: 'run-2', status: 'AWAITING_ACTIVATION', lastError: expect.any(String) });
    const prisma: any = { integrationConfig: { findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'integration-2', organisationId: 'org-1', status: 'CONNECTED', integrationType: 'SUPPLIER_CATALOGUE' }) }, integrationSyncRun: { create } };
    prisma.$transaction = jest.fn(async (callback: (value: any) => Promise<unknown>) => callback(prisma));
    const audit = { record: jest.fn().mockResolvedValue({}) };
    const service = new IntegrationsService(prisma, {} as any, audit as any, {} as any);
    await expect(service.sync({ organisationId: 'org-1', userId: 'user-1' } as any, 'integration-2')).resolves.toMatchObject({ status: 'AWAITING_ACTIVATION' });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'AWAITING_ACTIVATION', lastError: expect.stringContaining('No authorized adapter') }) }));
  });

  it('rejects a concurrent sync retry that no longer matches the claimed attempt', async () => {
    const prisma: any = {
      integrationSyncRun: {
        findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'run-1', status: 'FAILED', attempts: 2, integrationId: 'integration-1', integration: { id: 'integration-1', organisationId: 'org-1', status: 'CONNECTED', integrationType: 'BANK' } }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        findUniqueOrThrow: jest.fn(),
      },
    };
    prisma.$transaction = jest.fn(async (callback: (value: any) => Promise<unknown>) => callback(prisma));
    const service = new IntegrationsService(prisma, {} as any, { record: jest.fn() } as any, {} as any);
    await expect(service.retrySync({ organisationId: 'org-1', userId: 'user-1' } as any, 'run-1')).rejects.toThrow(/changed before retry/);
    expect(prisma.integrationSyncRun.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'run-1', status: 'FAILED', attempts: 2, integration: { organisationId: 'org-1' } } }));
    expect(prisma.integrationSyncRun.findUniqueOrThrow).not.toHaveBeenCalled();
  });

  it('bounds webhook event identifiers and payloads', async () => {
    const query = Object.assign(new IntegrationWebhookDto(), { eventId: '', payload: '' });
    const errors = await validate(query);
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['eventId', 'payload']));
  });

  it('normalizes webhook event identifiers before replay deduplication', () => {
    expect(plainToInstance(IntegrationWebhookDto, { eventId: '  event-42  ', payload: '{}' }).eventId).toBe('event-42');
  });

  it('applies an authorized supplier-payment settlement only from APPROVED state', async () => {
    const updated = { id: 'payment-1', status: 'SETTLED', providerReference: 'BANK-42' };
    const tx = {
      supplierPaymentRequest: {
        findFirst: jest.fn().mockResolvedValue({ id: 'payment-1', organisationId: 'org-1', status: 'APPROVED', amountMinor: 100n, currency: 'TZS' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue(updated),
      },
      supplierPaymentHistory: { create: jest.fn().mockResolvedValue({}) },
      journalEntry: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({ id: 'journal-1', lines: [] }) },
      accountingPeriod: { findFirst: jest.fn().mockResolvedValue({ id: 'period-1' }) },
      account: { findMany: jest.fn().mockResolvedValue([{ id: 'ap', code: '2000', currency: 'TZS' }, { id: 'cash', code: '1000', currency: 'TZS' }]) },
    };
    const audit = { record: jest.fn().mockResolvedValue({}) };
    const outbox = { enqueue: jest.fn().mockResolvedValue({}) };
    const service = new IntegrationsService({} as any, {} as any, audit as any, outbox as any);
    const result = await (service as any).applyProviderSettlement({ id: 'integration-1', organisationId: 'org-1', integrationType: 'BANK', userId: 'actor-1' }, JSON.stringify({ eventType: 'SUPPLIER_PAYMENT_SETTLED', requestId: 'payment-1', providerReference: 'BANK-42' }), tx);
    expect(result).toMatchObject({ handled: true, applied: 1, error: null });
    expect(tx.supplierPaymentRequest.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'payment-1' }, data: expect.objectContaining({ status: 'SETTLED', providerReference: 'BANK-42' }) }));
    expect(tx.supplierPaymentHistory.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ actorId: 'actor-1', toStatus: 'SETTLED' }) }));
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'supplier_payment.provider_settled', actorId: 'actor-1' }), tx);
    expect(outbox.enqueue).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'supplier_payment.settled', aggregateId: 'payment-1' }), tx);
  });

  it('does not settle a supplier payment before approval', async () => {
    const tx = { supplierPaymentRequest: { findFirst: jest.fn().mockResolvedValue({ id: 'payment-1', organisationId: 'org-1', status: 'SUBMITTED' }) } };
    const service = new IntegrationsService({} as any, {} as any, { record: jest.fn() } as any, { enqueue: jest.fn() } as any);
    const result = await (service as any).applyProviderSettlement({ id: 'integration-1', organisationId: 'org-1', integrationType: 'BANK', userId: 'actor-1' }, JSON.stringify({ eventType: 'SUPPLIER_PAYMENT_SETTLED', requestId: 'payment-1', providerReference: 'BANK-42' }), tx);
    expect(result).toMatchObject({ handled: true, applied: 0 });
    expect(result.error).toMatch(/APPROVED/);
  });

  it('activates a pending paid subscription only after matching provider evidence', async () => {
    const tx = {
      billingRecord: {
        findFirst: jest.fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'billing-1', organisationId: 'org-1', amountMinor: 5000n, currency: 'TZS', status: 'PENDING', subscriptionId: 'sub-1', subscription: { id: 'sub-1', planId: 'plan-1', status: 'PENDING_PAYMENT', plan: { currency: 'TZS' } } }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      organisationSubscription: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      subscriptionHistory: { create: jest.fn().mockResolvedValue({}) },
    };
    const audit = { record: jest.fn().mockResolvedValue({}) };
    const outbox = { enqueue: jest.fn().mockResolvedValue({}) };
    const service = new IntegrationsService({} as any, {} as any, audit as any, outbox as any);
    const result = await (service as any).applyProviderSettlement({ id: 'integration-1', organisationId: 'org-1', integrationType: 'CARD_PROVIDER', userId: 'actor-1' }, JSON.stringify({ eventType: 'SUBSCRIPTION_PAYMENT_SUCCEEDED', requestId: 'billing-1', providerReference: 'CARD-42', amountMinor: '5000', currency: 'tzs' }), tx);
    expect(result).toMatchObject({ handled: true, applied: 1, subscriptionId: 'sub-1' });
    expect(tx.organisationSubscription.updateMany).toHaveBeenCalledWith({ where: { id: 'sub-1', organisationId: 'org-1', status: 'PENDING_PAYMENT' }, data: { status: 'ACTIVE' } });
    expect(outbox.enqueue).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'subscription.activated', aggregateId: 'sub-1' }), tx);
  });

  it('rejects subscription billing evidence that changes the pending commercial amount', async () => {
    const tx = {
      billingRecord: {
        findFirst: jest.fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'billing-1', organisationId: 'org-1', amountMinor: 5000n, currency: 'TZS', status: 'PENDING', subscriptionId: 'sub-1', subscription: { id: 'sub-1', planId: 'plan-1', status: 'PENDING_PAYMENT', plan: { currency: 'TZS' } } }),
      },
    };
    const service = new IntegrationsService({} as any, {} as any, { record: jest.fn() } as any, { enqueue: jest.fn() } as any);
    const result = await (service as any).applyProviderSettlement({ id: 'integration-1', organisationId: 'org-1', integrationType: 'CARD_PROVIDER', userId: 'actor-1' }, JSON.stringify({ eventType: 'SUBSCRIPTION_PAYMENT_SUCCEEDED', requestId: 'billing-1', providerReference: 'CARD-43', amountMinor: '5001', currency: 'TZS' }), tx);
    expect(result).toMatchObject({ handled: true, applied: 0 });
    expect(result.error).toMatch(/does not match/);
  });

  it('does not post a supplier settlement journal when the approval claim is lost', async () => {
    const tx = {
      supplierPaymentRequest: {
        findFirst: jest.fn().mockResolvedValue({ id: 'payment-1', organisationId: 'org-1', status: 'APPROVED', amountMinor: 100n, currency: 'TZS' }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      journalEntry: { findUnique: jest.fn(), create: jest.fn() },
    };
    const service = new IntegrationsService({} as any, {} as any, { record: jest.fn() } as any, { enqueue: jest.fn() } as any);
    await expect((service as any).applyProviderSettlement({ id: 'integration-1', organisationId: 'org-1', integrationType: 'BANK', userId: 'actor-1' }, JSON.stringify({ eventType: 'SUPPLIER_PAYMENT_SETTLED', requestId: 'payment-1', providerReference: 'BANK-42' }), tx)).rejects.toThrow(/already applied or changed/);
    expect(tx.journalEntry.create).not.toHaveBeenCalled();
  });

  it('treats a repeated provider reference as an idempotent settlement', async () => {
    const tx = {
      supplierPaymentRequest: {
        findFirst: jest.fn().mockResolvedValue({ id: 'payment-1', organisationId: 'org-1', status: 'SETTLED', providerReference: 'BANK-42' }),
        update: jest.fn(),
      },
    };
    const service = new IntegrationsService({} as any, {} as any, { record: jest.fn() } as any, { enqueue: jest.fn() } as any);
    const result = await (service as any).applyProviderSettlement({ id: 'integration-1', organisationId: 'org-1', integrationType: 'BANK', userId: 'actor-1' }, JSON.stringify({ eventType: 'SUPPLIER_PAYMENT_SETTLED', requestId: 'payment-1', providerReference: 'BANK-42' }), tx);
    expect(result).toMatchObject({ handled: true, applied: 0, error: null, idempotent: true });
    expect(tx.supplierPaymentRequest.update).not.toHaveBeenCalled();
  });

  it('posts a balanced supplier-payment settlement journal when an integration actor is configured', async () => {
    const entry = { id: 'journal-1', lines: [{ debitMinor: 100n, creditMinor: 0n }, { debitMinor: 0n, creditMinor: 100n }] };
    const tx = {
      supplierPaymentRequest: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      journalEntry: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue(entry) },
      accountingPeriod: { findFirst: jest.fn().mockResolvedValue({ id: 'period-1' }) },
      account: { findMany: jest.fn().mockResolvedValue([{ id: 'ap', code: '2000', currency: 'TZS' }, { id: 'cash', code: '1000', currency: 'TZS' }]) },
    };
    const audit = { record: jest.fn().mockResolvedValue({}) };
    const service = new IntegrationsService({} as any, {} as any, audit as any, { enqueue: jest.fn() } as any);
    const result = await (service as any).postSupplierPaymentSettlementJournal(tx, { id: 'integration-1', organisationId: 'org-1', integrationType: 'BANK', userId: 'actor-1' }, { id: 'payment-1', organisationId: 'org-1', amountMinor: 100n, currency: 'TZS' }, 'BANK-42');
    expect(result).toBe(entry);
    expect(tx.journalEntry.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ createdById: 'actor-1', currency: 'TZS', lines: { create: expect.arrayContaining([expect.objectContaining({ debitMinor: 100n, creditMinor: 0n }), expect.objectContaining({ debitMinor: 0n, creditMinor: 100n })]) } }) }));
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'accounting.provider_settlement.posted' }), tx);
  });

  it('requires actual provider FX evidence and posts balanced source/target journals', async () => {
    const tx = {
      exchangeRequest: {
        findFirst: jest.fn().mockResolvedValue({ id: 'exchange-1', organisationId: 'org-1', status: 'APPROVED', providerReference: null, fromCurrency: 'TZS', toCurrency: 'CNY', sourceAmountMinor: 100n, feeMinor: 5n }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn().mockResolvedValue({ id: 'exchange-1', status: 'SETTLED', providerReference: 'FX-42' }),
      },
      exchangeSettlement: { create: jest.fn().mockResolvedValue({ id: 'settlement-1', settledAt: new Date('2026-01-01T00:00:00Z') }) },
      exchangeRequestHistory: { create: jest.fn().mockResolvedValue({}) },
      accountingPeriod: { findFirst: jest.fn().mockResolvedValue({ id: 'period-1' }) },
      account: { findMany: jest.fn().mockImplementation(({ where }: any) => where.currency === 'TZS' ? [{ id: 'cash-tzs', code: '1000', currency: 'TZS' }, { id: 'clearing-tzs', code: '2100', currency: 'TZS' }, { id: 'revenue-tzs', code: '4000', currency: 'TZS' }] : [{ id: 'clearing-cny', code: '2100-CNY', currency: 'CNY' }, { id: 'cash-cny', code: '1000-CNY', currency: 'CNY' }]) },
      journalEntry: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(({ data }: any) => ({ id: data.reference, lines: data.lines.create })),
      },
    };
    const audit = { record: jest.fn().mockResolvedValue({}) };
    const service = new IntegrationsService({} as any, {} as any, audit as any, { enqueue: jest.fn().mockResolvedValue({}) } as any);
    const result = await (service as any).applyProviderSettlement({ id: 'integration-1', organisationId: 'org-1', integrationType: 'BANK', userId: 'actor-1' }, JSON.stringify({ eventType: 'EXCHANGE_SETTLED', requestId: 'exchange-1', providerReference: 'FX-42', sourceAmountMinor: '100', targetAmountMinor: '1', feeMinor: '5', settledRate: '0.01' }), tx);
    expect(result).toMatchObject({ handled: true, applied: 1, error: null, settlementId: 'settlement-1' });
    expect(tx.journalEntry.create).toHaveBeenCalledTimes(2);
    expect(tx.exchangeSettlement.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ sourceAmountMinor: 100n, targetAmountMinor: 1n, feeMinor: 5n, settledRate: expect.anything() }) }));
    expect(tx.exchangeRequestHistory.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ actorId: 'actor-1', toStatus: 'SETTLED' }) }));
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'exchange.provider_settled', actorId: 'actor-1' }), tx);
  });

  it('rejects FX settlement evidence that changes the approved source amount', async () => {
    const tx = { exchangeRequest: { findFirst: jest.fn().mockResolvedValue({ id: 'exchange-1', organisationId: 'org-1', status: 'APPROVED', providerReference: null, fromCurrency: 'TZS', toCurrency: 'CNY', sourceAmountMinor: 100n, feeMinor: 5n }), updateMany: jest.fn().mockResolvedValue({ count: 1 }) } };
    const service = new IntegrationsService({} as any, {} as any, { record: jest.fn() } as any, { enqueue: jest.fn() } as any);
    await expect((service as any).applyProviderSettlement({ id: 'integration-1', organisationId: 'org-1', integrationType: 'BANK', userId: 'actor-1' }, JSON.stringify({ eventType: 'EXCHANGE_SETTLED', requestId: 'exchange-1', providerReference: 'FX-42', sourceAmountMinor: '101', targetAmountMinor: '1', feeMinor: '5', settledRate: '0.01' }), tx)).rejects.toThrow('do not match');
  });

  it('does not post exchange journals when the settlement claim is lost', async () => {
    const tx = {
      exchangeRequest: {
        findFirst: jest.fn().mockResolvedValue({ id: 'exchange-1', organisationId: 'org-1', status: 'APPROVED', fromCurrency: 'TZS', toCurrency: 'CNY', sourceAmountMinor: 100n, feeMinor: 5n }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      journalEntry: { findUnique: jest.fn(), create: jest.fn() },
    };
    const service = new IntegrationsService({} as any, {} as any, { record: jest.fn() } as any, { enqueue: jest.fn() } as any);
    await expect((service as any).applyProviderSettlement({ id: 'integration-1', organisationId: 'org-1', integrationType: 'BANK', userId: 'actor-1' }, JSON.stringify({ eventType: 'EXCHANGE_SETTLED', requestId: 'exchange-1', providerReference: 'FX-42', sourceAmountMinor: '100', targetAmountMinor: '1', feeMinor: '5', settledRate: '0.01' }), tx)).rejects.toThrow(/already applied or changed/);
    expect(tx.journalEntry.create).not.toHaveBeenCalled();
  });
});
