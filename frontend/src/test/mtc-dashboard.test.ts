import { describe, expect, it } from 'vitest';
import { roles, canPreviewPage } from '@/lib/mtc-data';
import { roleDashboards } from '@/lib/mtc-dashboard';
import { useTradeStore } from '@/lib/mtc-store';
import { pagesForPermissions } from '@/lib/mtc-actions';

describe('role preview model', () => {
  it('contains exactly the four approved user roles', () => {
    expect(roles).toEqual(['Super Admin', 'Operator', 'Warehouse & Logistics Staff', 'Customer']);
    expect(new Set(Object.values(roleDashboards).map(profile => profile.title)).size).toBe(4);
  });
  it.each(roles)('switches dashboard state to %s', role => {
    useTradeStore.getState().setRole(role);
    expect(useTradeStore.getState().role).toBe(role);
    expect(roleDashboards[role]).toBeDefined();
  });
  it('does not embed role-specific business records in browser dashboard data', () => {
    for (const profile of Object.values(roleDashboards)) expect(Object.keys(profile)).toEqual(['title', 'description']);
  });
  it('keeps specialist access within each role preview', () => {
    expect(canPreviewPage('Warehouse & Logistics Staff', 'warehouses')).toBe(true);
    expect(canPreviewPage('Warehouse & Logistics Staff', 'payments')).toBe(false);
    expect(canPreviewPage('Customer', 'deals')).toBe(true);
    expect(canPreviewPage('Customer', 'users')).toBe(false);
  });
  it('keeps permission-filtered navigation separate from previews', () => {
    expect(pagesForPermissions(['warehouse.view', 'warehouse.enquire'])).toContain('warehouses');
    expect(pagesForPermissions(['warehouse.view', 'warehouse.enquire'])).not.toContain('payments');
  });
});
