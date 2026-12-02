export const customerTransitions: Record<string, string[]> = {
  PROSPECT: ['ONBOARDING', 'ARCHIVED'], ONBOARDING: ['ACTIVE', 'SUSPENDED', 'ARCHIVED'], ACTIVE: ['SUSPENDED', 'ARCHIVED'], SUSPENDED: ['ACTIVE', 'ARCHIVED'], ARCHIVED: [],
};
export function canCustomerTransition(from: string, to: string) { return customerTransitions[from]?.includes(to) ?? false; }
