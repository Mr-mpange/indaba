import { BadRequestException } from '@nestjs/common';
import { featureEnabled, normalizePlanCurrency, parseNonNegativeMinor, safeSubscription, safeSubscriptionPlan, shouldRetrySubscriptionConflict, SubscriptionController, subscriptionPeriodEnd, subscriptionStatusForPlan, SubscriptionService } from './subscriptions.module';
import { PERMISSIONS_KEY } from '../../common/decorators/permissions.decorator';

describe('subscription monetary input', () => {
  it('preserves large decimal-string plan prices', () => {
    expect(parseNonNegativeMinor('9007199254740993', 'monthlyPriceMinor')).toBe(9007199254740993n);
  });

  it('rejects negative, decimal and malformed plan prices', () => {
    expect(() => parseNonNegativeMinor('-1', 'monthlyPriceMinor')).toThrow(BadRequestException);
    expect(() => parseNonNegativeMinor('1.25', 'monthlyPriceMinor')).toThrow(BadRequestException);
    expect(() => parseNonNegativeMinor('unknown', 'monthlyPriceMinor')).toThrow(BadRequestException);
  });

  it('serializes plan and billing minor units for JSON responses', () => {
    expect(safeSubscriptionPlan({ monthlyPriceMinor: 10n })).toEqual({ monthlyPriceMinor: '10' });
    expect(safeSubscription({ plan: { monthlyPriceMinor: 10n }, billingRecords: [{ amountMinor: 4n }] })).toEqual({ plan: { monthlyPriceMinor: '10' }, billingRecords: [{ amountMinor: '4' }] });
  });

  it('requires a three-letter plan currency', () => {
    expect(normalizePlanCurrency(' tzs ')).toBe('TZS');
    expect(() => normalizePlanCurrency('TZ')).toThrow(BadRequestException);
    expect(() => normalizePlanCurrency('EUR')).toThrow(BadRequestException);
  });

  it('requires an exact feature entitlement and does not treat ai_features as a wildcard', () => {
    expect(featureEnabled({ copilot: true, ai_features: true }, 'copilot')).toBe(true);
    expect(featureEnabled({ copilot: true, ai_features: true }, 'payments')).toBe(false);
    expect(featureEnabled({ copilot: true }, '  ')).toBe(false);
  });

  it('keeps long trials usable through their advertised trial end', () => {
    const start = new Date('2026-01-01T00:00:00.000Z');
    const period = subscriptionPeriodEnd(start, 90);
    expect(period.trialEndsAt?.toISOString()).toBe('2026-04-01T00:00:00.000Z');
    expect(period.currentPeriodEnd).toEqual(period.trialEndsAt);
  });

  it('fails closed for paid plan changes until billing confirmation', () => {
    expect(subscriptionStatusForPlan(0n)).toBe('ACTIVE');
    expect(subscriptionStatusForPlan(1n)).toBe('PENDING_PAYMENT');
  });

  it('requires subscription-view permission for the plan catalogue', () => {
    expect(Reflect.getMetadata(PERMISSIONS_KEY, SubscriptionController.prototype.plans)).toEqual(['subscriptions.view']);
  });

  it('retries serializable subscription conflicts only within the bounded window', () => {
    expect(shouldRetrySubscriptionConflict({ code: 'P2034' }, 0)).toBe(true);
    expect(shouldRetrySubscriptionConflict({ code: 'P2034' }, 1)).toBe(true);
    expect(shouldRetrySubscriptionConflict({ code: 'P2034' }, 2)).toBe(false);
    expect(shouldRetrySubscriptionConflict({ code: 'P2002' }, 0)).toBe(false);
  });

  it('supersedes pending billing evidence before changing plans', async () => {
    const tx: any = {
      organisationSubscription: {
        findFirst: jest.fn().mockResolvedValue({ id: 'sub-1', planId: 'plan-old', status: 'PENDING_PAYMENT', currentPeriodEnd: new Date('2030-01-01'), plan: { id: 'plan-old' } }),
        update: jest.fn().mockResolvedValue({ id: 'sub-1', planId: 'plan-new', status: 'PENDING_PAYMENT' }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'sub-1', plan: { monthlyPriceMinor: 100n }, billingRecords: [], history: [] }),
      },
      subscriptionPlan: { findFirst: jest.fn().mockResolvedValue({ id: 'plan-new', code: 'pro', monthlyPriceMinor: 100n, currency: 'TZS' }) },
      billingRecord: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), create: jest.fn().mockResolvedValue({}) },
      subscriptionHistory: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma: any = { $transaction: jest.fn(async (callback: (value: any) => unknown) => callback(tx)) };
    const service = new SubscriptionService(prisma, { record: jest.fn().mockResolvedValue({}) } as any);

    await service.changePlan({ organisationId: 'org-1', userId: 'user-1' } as any, { planCode: 'pro' });

    expect(tx.billingRecord.updateMany).toHaveBeenCalledWith({ where: { subscriptionId: 'sub-1', status: 'PENDING' }, data: { status: 'FAILED', failureReason: 'Superseded by an authorised plan change' } });
  });
});
