import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { isSubscriptionUsable } from './subscription.rules';

@Injectable()
export class EntitlementService {
  constructor(private readonly prisma: PrismaService) {}
  async assertAllowed(organisationId: string, feature: string) {
    const now = new Date();
    const subscription = await this.prisma.organisationSubscription.findFirst({ where: { organisationId, currentPeriodEnd: { gt: now }, OR: [{ status: 'ACTIVE' }, { status: 'TRIALING', trialEndsAt: { gt: now } }] }, include: { plan: true }, orderBy: { createdAt: 'desc' } });
    if (!subscription || !isSubscriptionUsable(subscription, now)) throw new ForbiddenException('An active subscription is required for this feature');
    const features = subscription.plan.features;
    const enabled = typeof features === 'object' && features !== null && !Array.isArray(features) && (features as Record<string, unknown>)[feature] === true;
    if (!enabled) throw new ForbiddenException(`Feature is not enabled for ${feature}`);
  }
}
