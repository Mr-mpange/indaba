import { AiUsageService } from './ai-usage.service';

describe('AiUsageService', () => {
  it('does not count provider inference health checks or failed calls against quotas', async () => {
    const count = jest.fn().mockResolvedValue(0);
    const prisma = {
      organisationSubscription: {
        findFirst: jest.fn().mockResolvedValue({ status: 'ACTIVE', currentPeriodEnd: new Date(Date.now() + 86_400_000), trialEndsAt: null, plan: { features: { copilot: true }, quotas: { ai_requests: 10 } } }),
      },
      aiUsageRecord: { count, findMany: jest.fn() },
    };
    await new AiUsageService(prisma as any).assertAllowed('org-1', 'copilot');
    expect(count).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ feature: { not: 'provider_inference_test' }, status: { notIn: ['FAILED', 'failed', 'provider_unavailable', 'PROVIDER_UNAVAILABLE'] } }) }));
  });

  it('counts copilot embeddings toward a feature-specific quota and spending limit', async () => {
    const count = jest.fn().mockResolvedValue(1);
    const findMany = jest.fn().mockResolvedValue([{ estimatedCostMinor: 100n, providerCostMinor: null }]);
    const prisma = {
      organisationSubscription: { findFirst: jest.fn().mockResolvedValue({ status: 'ACTIVE', currentPeriodEnd: new Date(Date.now() + 86_400_000), trialEndsAt: null, plan: { features: { copilot: true }, quotas: { copilot: 2, spending_limits_minor: { copilot: '500' } } } }) },
      aiUsageRecord: { count, findMany },
    };
    await new AiUsageService(prisma as any).assertAllowed('org-1', 'copilot');
    expect(count).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ feature: { in: ['copilot', 'copilot_embedding'] } }) }));
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ feature: { in: ['copilot', 'copilot_embedding'] } }) }));
  });
});
