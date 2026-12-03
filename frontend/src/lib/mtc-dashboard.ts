import type { Role } from './mtc-data';

/** Browser-safe role copy only. Live metrics are loaded from the API by the dashboard. */
export const roleDashboards: Record<Role, { title: string; description: string }> = {
  'Super Admin': { title: 'Business overview', description: 'Financial health, trade performance and the operational exceptions that need attention.' },
  Operator: { title: 'Operations workspace', description: 'Supervise automated requests, deals, orders, payments and shipment exceptions.' },
  'Warehouse & Logistics Staff': { title: 'Warehouse & logistics', description: 'Manage assigned capacity, cargo handling and confirmed shipment milestones.' },
  Customer: { title: 'Your trade overview', description: 'Follow your quotations, orders, payments and shipments in one place.' },
};
