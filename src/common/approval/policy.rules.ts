export type ApprovalPolicyLike = { currency: string; thresholdMinor: bigint; permission: string; active: boolean };

export function requiredApprovalPermission(policies: ApprovalPolicyLike[], currency: string, amountMinor: bigint): string | null {
  const normalized = currency.toUpperCase();
  const applicable = policies
    .filter(policy => policy.active && policy.currency.toUpperCase() === normalized && policy.thresholdMinor <= amountMinor)
    .sort((left, right) => right.thresholdMinor > left.thresholdMinor ? 1 : right.thresholdMinor < left.thresholdMinor ? -1 : 0);
  return applicable[0]?.permission ?? null;
}

export function hasApprovalPermission(permissions: string[], required: string | null): boolean {
  return required === null || permissions.includes('*') || permissions.includes(required);
}
