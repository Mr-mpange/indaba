import { canPreviewPage, type PageKey, type Role } from './mtc-data';

const pagePermissions: Record<PageKey, readonly string[]> = {
 sourcing: ['sourcing.view', 'sourcing.create', 'sourcing.manage'], suppliers: ['suppliers.view', 'suppliers.manage'], procurement: ['procurement.view', 'procurement.manage'],
 payments: ['payments.view', 'payments.create', 'payments.approve'], exchange: ['payments.view', 'payments.create'],
 warehouses: ['warehouse.view', 'warehouse.enquire', 'warehouse.book', 'warehouse.manage'], shipments: ['logistics.view', 'logistics.manage'], documents: ['documents.manage'],
 analytics: ['reports.view'], reports: ['reports.view', 'reports.export'], customers: ['crm.view', 'crm.manage'], users: ['platform.users.manage'],
 settings: ['platform.settings.manage'], notifications: ['notifications.view'], support: ['platform.support.view', 'platform.support.create'], integrations: ['platform.settings.manage'],
 security: ['platform.security.view'], 'ai-usage': ['platform.ai.manage'], quotations: ['sourcing.view', 'procurement.view'], deals: ['sourcing.view', 'sourcing.manage'], orders: ['procurement.view', 'procurement.manage'],
 transactions: ['payments.view'], payouts: ['payments.view', 'payments.approve'], tracking: ['logistics.view'], exceptions: ['reports.view', 'payments.review', 'logistics.manage'], 'ai-activity': ['platform.ai.manage', 'reports.view'],
};
export function canOpenPageWithPermissions(page: PageKey, permissions: string[]) { return permissions.includes('*') || pagePermissions[page].some(permission => permissions.includes(permission)); }
const createPermissions: Partial<Record<PageKey, readonly string[]>> = { sourcing: ['sourcing.create'], suppliers: ['suppliers.manage'], procurement: ['procurement.manage'], payments: ['payments.create'], exchange: ['payments.create'], warehouses: ['warehouse.enquire', 'warehouse.book', 'warehouse.manage'], shipments: ['logistics.manage'], customers: ['crm.manage'], users: ['platform.users.manage'], reports: ['reports.export'], support: ['platform.support.create'], 'ai-usage': ['platform.ai.manage'], settings: ['platform.settings.manage'] };
export function canCreatePageWithPermissions(page: PageKey, permissions: string[]) { if (permissions.includes('*')) return true; return Boolean(createPermissions[page]?.every(permission => permissions.includes(permission))); }
export function pagesForPermissions(permissions: string[]): PageKey[] { return (Object.keys(pagePermissions) as PageKey[]).filter(page => canOpenPageWithPermissions(page, permissions)); }
// Preview visibility only; backend authorization remains authoritative.
const managers: Role[] = ['Super Admin'];
const operations: Role[] = ['Super Admin', 'Operator'];
export const requestRoles: Partial<Record<PageKey, readonly Role[]>> = { sourcing: [...operations, 'Customer'], suppliers: operations, procurement: operations, payments: [...operations, 'Customer'], exchange: [...operations, 'Customer'], warehouses: [...operations, 'Warehouse & Logistics Staff', 'Customer'], shipments: [...operations, 'Warehouse & Logistics Staff'], quotations: [...operations, 'Customer'], customers: operations, support: ['Super Admin', 'Operator', 'Warehouse & Logistics Staff', 'Customer'] };
export function canCreateRequest(role: Role, page: PageKey) { return canPreviewPage(role, page) && (requestRoles[page]?.includes(role) ?? false); }
export function canReviewRequest(role: Role, page: PageKey) { if (managers.includes(role)) return true; if (role === 'Operator') return ['sourcing', 'suppliers', 'procurement', 'warehouses', 'shipments', 'quotations', 'customers', 'support', 'deals', 'orders', 'exceptions', 'transactions', 'payouts'].includes(page); return role === 'Warehouse & Logistics Staff' && ['warehouses', 'shipments'].includes(page); }
export function previewAction(role: Role, page: PageKey): 'create' | 'use' | 'view' { if (!canPreviewPage(role, page)) return 'view'; if (canCreateRequest(role, page)) return 'create'; if (['documents', 'notifications', 'reports', 'analytics', 'tracking'].includes(page)) return 'use'; if (['users', 'integrations', 'ai-usage', 'ai-activity', 'security'].includes(page) && managers.includes(role)) return 'use'; return 'view'; }
