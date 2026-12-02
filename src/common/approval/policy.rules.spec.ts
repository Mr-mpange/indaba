import { hasApprovalPermission, requiredApprovalPermission } from './policy.rules';

describe('approval policy rules', () => {
  const policies = [
    { currency: 'TZS', thresholdMinor: 100000n, permission: 'payments.supervisor', active: true },
    { currency: 'TZS', thresholdMinor: 1000000n, permission: 'payments.director', active: true },
    { currency: 'TZS', thresholdMinor: 5000000n, permission: 'payments.disabled', active: false },
  ];

  it('selects the highest active threshold met by the actual amount', () => {
    expect(requiredApprovalPermission(policies, 'tzs', 250000n)).toBe('payments.supervisor');
    expect(requiredApprovalPermission(policies, 'TZS', 1500000n)).toBe('payments.director');
    expect(requiredApprovalPermission(policies, 'USD', 1500000n)).toBeNull();
  });

  it('supports wildcard and exact permission checks without granting inactive policy access', () => {
    expect(hasApprovalPermission(['payments.director'], 'payments.director')).toBe(true);
    expect(hasApprovalPermission(['*'], 'payments.director')).toBe(true);
    expect(hasApprovalPermission(['payments.supervisor'], 'payments.director')).toBe(false);
    expect(hasApprovalPermission([], null)).toBe(true);
  });
});
