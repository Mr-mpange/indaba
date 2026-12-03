import { describe, expect, it } from 'vitest';
import { canCreateRequest, canReviewRequest, previewAction } from '@/lib/mtc-actions';

describe('role-appropriate trade actions', () => {
  it('lets customers submit requests and payments while shipment events remain staff work', () => {
    expect(canCreateRequest('Customer', 'sourcing')).toBe(true);
    expect(canCreateRequest('Customer', 'payments')).toBe(true);
    expect(canCreateRequest('Customer', 'shipments')).toBe(false);
  });
  it('lets operators supervise deals and manage trade records', () => {
    expect(canCreateRequest('Operator', 'suppliers')).toBe(true);
    expect(canReviewRequest('Operator', 'deals')).toBe(true);
    expect(canReviewRequest('Operator', 'payouts')).toBe(true);
  });
  it('limits warehouse staff to assigned operations and shipment work', () => {
    expect(canReviewRequest('Warehouse & Logistics Staff', 'shipments')).toBe(true);
    expect(canReviewRequest('Warehouse & Logistics Staff', 'payments')).toBe(false);
    expect(canCreateRequest('Warehouse & Logistics Staff', 'payments')).toBe(false);
  });
  it('uses reports for reading rather than generic creation', () => {
    expect(previewAction('Operator', 'reports')).toBe('use');
    expect(canCreateRequest('Operator', 'reports')).toBe(false);
  });
});
