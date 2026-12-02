import { describe, expect, it } from 'vitest';
import { canCreateRequest, canReviewRequest, previewAction } from '@/lib/mtc-actions';

describe('Role-appropriate trade actions', () => {
  it('lets customers request sourcing and payments, not create shipments', () => {
    expect(canCreateRequest('Customer', 'sourcing')).toBe(true);
    expect(canCreateRequest('Customer', 'payments')).toBe(true);
    expect(canCreateRequest('Customer', 'shipments')).toBe(false);
  });
  it('lets suppliers submit quotations but not purchase orders', () => {
    expect(canCreateRequest('Supplier', 'quotations')).toBe(true);
    expect(canCreateRequest('Supplier', 'procurement')).toBe(false);
  });
  it('keeps finance decisions with finance staff', () => {
    expect(canReviewRequest('Finance Officer', 'payments')).toBe(true);
    expect(canReviewRequest('Customer', 'payments')).toBe(false);
    expect(canReviewRequest('Logistics Officer', 'payments')).toBe(false);
  });
  it('gives logistics staff shipment actions instead of finance creation', () => {
    expect(canCreateRequest('Logistics Officer', 'shipments')).toBe(true);
    expect(canCreateRequest('Logistics Officer', 'payments')).toBe(false);
  });
  it('uses reports for reading and exports rather than generic creation', () => {
    expect(previewAction('Finance Officer', 'reports')).toBe('use');
    expect(canCreateRequest('Finance Officer', 'reports')).toBe(false);
  });
});