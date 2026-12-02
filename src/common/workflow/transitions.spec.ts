import { canWorkflowTransition, exchangeTransitions, supplierPaymentTransitions } from './transitions';
describe('payment workflow transitions', () => {
  it('requires review and approval before settlement', () => {
    expect(canWorkflowTransition(supplierPaymentTransitions, 'DRAFT', 'SETTLED')).toBe(false);
    expect(canWorkflowTransition(supplierPaymentTransitions, 'APPROVED', 'SETTLED')).toBe(true);
    expect(canWorkflowTransition(exchangeTransitions, 'QUOTED', 'SETTLED')).toBe(false);
    expect(canWorkflowTransition(exchangeTransitions, 'QUOTED', 'EXPIRED')).toBe(true);
    expect(canWorkflowTransition(exchangeTransitions, 'EXPIRED', 'APPROVED')).toBe(false);
  });
});
