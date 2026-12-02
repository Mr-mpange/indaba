import { isSubscriptionUsable } from './subscription.rules';

describe('subscription rules', () => {
  const now = new Date('2026-01-01T00:00:00Z');
  it('expires a trial at trialEndsAt even when the billing period remains open', () => {
    expect(isSubscriptionUsable({ status: 'TRIALING', currentPeriodEnd: new Date('2026-02-01T00:00:00Z'), trialEndsAt: new Date('2025-12-31T23:59:59Z') }, now)).toBe(false);
    expect(isSubscriptionUsable({ status: 'TRIALING', currentPeriodEnd: new Date('2026-02-01T00:00:00Z'), trialEndsAt: new Date('2026-01-02T00:00:00Z') }, now)).toBe(true);
  });
  it('allows active subscriptions only while the current period is open', () => {
    expect(isSubscriptionUsable({ status: 'ACTIVE', currentPeriodEnd: new Date('2026-02-02T00:00:00Z'), trialEndsAt: null }, now)).toBe(true);
    expect(isSubscriptionUsable({ status: 'ACTIVE', currentPeriodEnd: new Date('2025-12-31T23:59:59Z'), trialEndsAt: null }, now)).toBe(false);
  });
});
