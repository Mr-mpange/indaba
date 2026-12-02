import { describe, expect, it } from 'vitest';
import { roles, canPreviewPage } from '@/lib/mtc-data';
import { roleDashboards } from '@/lib/mtc-dashboard';
import { useTradeStore } from '@/lib/mtc-store';
import { pagesForPermissions } from '@/lib/mtc-actions';

describe('Role dashboard switching', () => {
  it.each(roles.filter(role => role !== 'Super Administrator'))('selects a distinct dashboard for %s', role => {
    useTradeStore.getState().setRole(role);
    const selected = useTradeStore.getState().role;
    if (selected === 'Super Administrator') throw new Error('Role did not switch');
    expect(selected).toBe(role);
    expect(roleDashboards[selected]).toBe(roleDashboards[role]);
    expect(new Set(Object.values(roleDashboards).map(p => p.title)).size).toBe(8);
  });
  it.each(roles.filter(role => role !== 'Super Administrator'))('keeps %s dashboard destinations within its preview', role => {
    const profile = roleDashboards[role];
    for (const page of [...profile.actions, profile.page, ...profile.metrics.map(m => m.page)]) {
      expect(canPreviewPage(role, page)).toBe(true);
    }
  });
  it('keeps customer activity scoped to Amani Trading', () => {
    expect(roleDashboards.Customer.records.map(r => r.id)).toEqual(['MTC-2026-0842']);
    expect(roleDashboards.Customer.shipments.map(r => r.id)).toEqual(['SHP-2026-0128']);
  });
  it('shows finance activity instead of sourcing and logistics', () => {
    expect(roleDashboards['Finance Officer'].records.map(r => r.id)).toEqual(['MTC-2026-0842', 'MTC-2026-0840', 'MTC-2026-0838']);
    expect(roleDashboards['Finance Officer'].shipments).toEqual([]);
  });
  it('scopes supplier opportunities and warehouse cargo to their sample organisations', () => {
    expect(roleDashboards.Supplier.records.map(r => r.id)).toEqual(['SRC-0048']);
    expect(roleDashboards['Warehouse Partner'].records.map(r => r.id)).toEqual(['SHP-2026-0128']);
  });
  it('handles organisation-defined roles without crashing and exposes only granted workspaces', () => {
    expect(canPreviewPage('Warehouse reviewer' as typeof roles[number], 'payments')).toBe(false);
    expect(pagesForPermissions(['warehouse.view', 'warehouse.enquire'])).toContain('warehouses');
    expect(pagesForPermissions(['warehouse.view', 'warehouse.enquire'])).not.toContain('payments');
  });
});
