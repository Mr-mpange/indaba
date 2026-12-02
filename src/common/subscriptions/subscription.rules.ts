export function isSubscriptionUsable(subscription: { status: string; currentPeriodEnd: Date; trialEndsAt: Date | null }, now = new Date()) {
  if (subscription.currentPeriodEnd <= now) return false;
  return subscription.status === 'ACTIVE' || (subscription.status === 'TRIALING' && subscription.trialEndsAt !== null && subscription.trialEndsAt > now);
}
