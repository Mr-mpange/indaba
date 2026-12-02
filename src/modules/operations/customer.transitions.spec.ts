import { canCustomerTransition } from './customer.transitions';
import { customerAccountManagerWhere, customerStatusWhere, customerVerificationWhere } from './operations.module';
describe('customer lifecycle', () => {
  it('does not allow activation from a prospect without onboarding', () => {
    expect(canCustomerTransition('PROSPECT', 'ACTIVE')).toBe(false);
    expect(canCustomerTransition('ONBOARDING', 'ACTIVE')).toBe(true);
    expect(canCustomerTransition('ARCHIVED', 'ACTIVE')).toBe(false);
  });

  it('scopes CRM transitions to the observed tenant and state', () => {
    expect(customerStatusWhere('customer-1', 'org-1', 'ONBOARDING')).toEqual({ id: 'customer-1', organisationId: 'org-1', status: 'ONBOARDING' });
    expect(customerVerificationWhere('customer-1', 'org-1', 'UNVERIFIED')).toEqual({ id: 'customer-1', organisationId: 'org-1', verificationStatus: 'UNVERIFIED' });
    expect(customerAccountManagerWhere('customer-1', 'org-1', null)).toEqual({ id: 'customer-1', organisationId: 'org-1', accountManagerId: null });
  });
});
