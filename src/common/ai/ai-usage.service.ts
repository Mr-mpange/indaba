import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { aiFeatureEnabled, quotaForFeature, spendingLimitForFeature, usageFeatureAliases } from './usage.rules';
import { isSubscriptionUsable } from '../subscriptions/subscription.rules';

@Injectable()
export class AiUsageService {
  constructor(private readonly prisma: PrismaService) {}
  async assertAllowed(organisationId: string, feature: string) {
    const now = new Date();
    const subscription = await this.prisma.organisationSubscription.findFirst({ where: { organisationId, currentPeriodEnd: { gt: now }, OR: [{ status: 'ACTIVE' }, { status: 'TRIALING', trialEndsAt: { gt: now } }] }, include: { plan: true }, orderBy: { createdAt: 'desc' } });
    if (!subscription || !isSubscriptionUsable(subscription, now)) throw new ForbiddenException('An active subscription is required for AI features');
    if (!aiFeatureEnabled(subscription.plan.features, feature)) throw new ForbiddenException(`AI feature is not enabled for ${feature}`);
    const period = { organisationId, createdAt: { gte: subscription.currentPeriodStart, lte: subscription.currentPeriodEnd } };
    const quota = quotaForFeature(subscription.plan.quotas, feature);
    if (quota) {
      const used = await this.prisma.aiUsageRecord.count({ where: { ...period, status: { notIn: ['FAILED', 'failed', 'provider_unavailable', 'PROVIDER_UNAVAILABLE'] }, feature: quota.scope === '*' ? { not: 'provider_inference_test' } : { in: usageFeatureAliases(quota.scope) } } });
      if (used >= quota.limit) throw new ForbiddenException(`AI usage quota exceeded for ${feature}`);
    }
    const spending = spendingLimitForFeature(subscription.plan.quotas, feature);
    if (spending) {
      const records = await this.prisma.aiUsageRecord.findMany({ where: { ...period, ...(spending.scope === '*' ? {} : { feature: { in: usageFeatureAliases(spending.scope) } }) }, select: { estimatedCostMinor: true, providerCostMinor: true } });
      const usedMinor = records.reduce((total, record) => total + (record.providerCostMinor ?? record.estimatedCostMinor ?? 0n), 0n);
      if (usedMinor >= spending.limitMinor) throw new ForbiddenException(`AI spending limit exceeded for ${feature}`);
    }
  }
}
