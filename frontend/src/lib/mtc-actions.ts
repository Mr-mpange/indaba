import { canPreviewPage, type PageKey, type Role } from './mtc-data';

const pagePermissions: Record<PageKey, readonly string[]> = {
 sourcing: ['sourcing.view', 'sourcing.create', 'sourcing.manage'], suppliers: ['suppliers.view', 'suppliers.manage'], procurement: ['procurement.view', 'procurement.manage'],
 payments: ['payments.view', 'payments.create', 'payments.submit', 'payments.approve'], verification: ['payments.view', 'payments.review'], exchange: ['payments.view', 'payments.create'],
 warehouses: ['warehouse.view', 'warehouse.enquire', 'warehouse.book', 'warehouse.manage'], shipments: ['logistics.view', 'logistics.manage'], messages: ['messaging.use'], documents: ['documents.manage'],
 copilot: ['ai.copilot.use'], analytics: ['reports.view'], reports: ['reports.view', 'reports.export'], customers: ['crm.view', 'crm.manage'], users: ['platform.users.manage', 'platform.roles.manage'],
 settings: ['platform.settings.manage'], notifications: ['notifications.view'], support: ['platform.support.view', 'platform.support.create'], integrations: ['platform.settings.manage'],
 security: ['platform.security.view'], 'ai-usage': ['platform.ai.manage'], quotations: ['sourcing.view', 'procurement.view'],
};

export function canOpenPageWithPermissions(page: PageKey, permissions: string[]) {
 return permissions.includes('*') || pagePermissions[page].some(permission => permissions.includes(permission));
}

const createPermissions: Partial<Record<PageKey, readonly string[]>> = {
 sourcing: ['sourcing.create'], suppliers: ['suppliers.manage'], procurement: ['procurement.manage'], payments: ['payments.create'], verification: ['payments.submit'], exchange: ['payments.create'],
 warehouses: ['warehouse.enquire', 'warehouse.book', 'warehouse.manage'], shipments: ['logistics.manage'], documents: ['documents.manage'], customers: ['crm.manage'], users: ['platform.users.manage', 'platform.roles.manage'],
 reports: ['reports.export'], support: ['platform.support.create'], 'ai-usage': ['platform.ai.manage'], settings: ['platform.settings.manage'],
};

export function canCreatePageWithPermissions(page: PageKey, permissions: string[]) {
 if (permissions.includes('*')) return true;
 const required = createPermissions[page];
 return Boolean(required?.every(permission => permissions.includes(permission)));
}

export function pagesForPermissions(permissions: string[]): PageKey[] {
 return (Object.keys(pagePermissions) as PageKey[]).filter(page => canOpenPageWithPermissions(page, permissions));
}

// This model controls previews only. Database policies enforce real account permissions.
const managers: Role[] = ['Super Administrator', 'Business Administrator'];
const operations: Role[] = [...managers, 'Operations Manager'];
export const requestRoles: Partial<Record<PageKey, readonly Role[]>> = {
  sourcing: [...operations, 'Procurement Officer', 'Customer'],
  suppliers: [...operations, 'Procurement Officer'],
  procurement: [...operations, 'Procurement Officer'],
  payments: [...managers, 'Finance Officer', 'Customer'],
  exchange: [...managers, 'Finance Officer', 'Customer'],
  warehouses: [...operations, 'Logistics Officer', 'Customer', 'Warehouse Partner'],
  shipments: [...operations, 'Logistics Officer', 'Warehouse Partner'],
  quotations: [...operations, 'Procurement Officer', 'Supplier', 'Customer'],
  customers: [...managers, 'Operations Manager'],
  support: ['Super Administrator', 'Business Administrator', 'Operations Manager', 'Procurement Officer', 'Finance Officer', 'Logistics Officer', 'Customer', 'Supplier', 'Warehouse Partner'],
};
export function canCreateRequest(role: Role, page: PageKey) {
  return canPreviewPage(role, page) && (requestRoles[page]?.includes(role) ?? false);
}
export function canReviewRequest(role: Role, page: PageKey) {
  if (managers.includes(role)) return true;
  if (role === 'Operations Manager') return ['sourcing', 'suppliers', 'procurement', 'warehouses', 'shipments', 'quotations', 'customers', 'support'].includes(page);
  if (role === 'Procurement Officer') return ['sourcing', 'suppliers', 'procurement', 'quotations'].includes(page);
  if (role === 'Finance Officer') return ['payments', 'exchange', 'verification'].includes(page);
  return role === 'Logistics Officer' && ['warehouses', 'shipments'].includes(page);
}
export function previewAction(role: Role, page: PageKey): 'create' | 'use' | 'view' {
  if (!canPreviewPage(role, page)) return 'view';
  if (canCreateRequest(role, page)) return 'create';
  if (['messages', 'documents', 'copilot', 'settings', 'notifications', 'reports', 'analytics', 'security'].includes(page)) return 'use';
  if (page === 'verification' && canReviewRequest(role, page)) return 'use';
  if (['users', 'integrations', 'ai-usage'].includes(page) && managers.includes(role)) return 'use';
  return 'view';
}
