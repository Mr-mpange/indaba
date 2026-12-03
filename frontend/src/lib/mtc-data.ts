export const roles = ['Super Admin', 'Operator', 'Warehouse & Logistics Staff', 'Customer'] as const;
export type Role = typeof roles[number];
export type TradeRecord = { id: string; name: string; company: string; type: string; amount: string; status: string; date: string; };
export type WarehouseRecord = { id: string; name: string; city: string; district: string; space: string; price: number; category: string; amenities: string[] };
export const pages = {
 sourcing: { title: 'Trade requests', description: 'Capture customer requirements and follow the backend automation that turns them into offers.', section: 'Trade operations', action: 'Submit a request' },
 suppliers: { title: 'Vendor directory', description: 'Manage suppliers and service providers as business records.', section: 'Trade operations', action: 'Add vendor' },
 procurement: { title: 'Procurement orders', description: 'Keep quotations, purchase orders and approvals moving.', section: 'Trade operations', action: 'Create purchase order' },
 payments: { title: 'Digital payments', description: 'Initiate customer payments and follow provider confirmed payment status.', section: 'Finance', action: 'Start payment' },
 exchange: { title: 'RMB exchange', description: 'Plan your supplier payments with transparent currency estimates.', section: 'Finance', action: 'Request exchange' },
 warehouses: { title: 'Warehouse marketplace', description: 'Find backend verified space for goods close to suppliers and ports.', section: 'Trade operations', action: 'Find a warehouse' },
 shipments: { title: 'Shipments', description: 'Review confirmed carrier and warehouse milestones for active orders.', section: 'Trade operations', action: 'Record shipment update' },
 documents: { title: 'Document intelligence', description: 'Your trade documents, organised and ready for review.', section: 'Workspace', action: 'Upload document' },
 analytics: { title: 'Business analytics', description: 'Turn your trade activity into clearer business decisions.', section: 'Intelligence', action: 'Export report' },
 reports: { title: 'Reports & templates', description: 'Professional reports for every part of your business.', section: 'Intelligence', action: 'Generate report' },
 customers: { title: 'Customer management', description: 'Manage customer relationships and business accounts.', section: 'Administration', action: 'Add customer' },
 users: { title: 'Staff & permissions', description: 'Invite staff and assign one of the four approved user roles.', section: 'Administration', action: 'Invite staff' },
 settings: { title: 'Settings', description: 'Manage your profile, business preferences and workspace.', section: 'Administration', action: 'Save changes' },
 notifications: { title: 'Notifications', description: 'Stay connected to the work that needs your attention.', section: 'Workspace', action: 'Mark all as read' },
 support: { title: 'Support centre', description: 'We are here to keep your trade journey moving.', section: 'Workspace', action: 'Create ticket' },
 integrations: { title: 'Integrations', description: 'Review verified connection status for payment, AI, carrier and messaging services.', section: 'Administration', action: 'Review integrations' },
 security: { title: 'Security & audit', description: 'Review live organisation security events and auditable account activity.', section: 'Administration', action: 'Export audit log' },
 'ai-usage': { title: 'AI usage & configuration', description: 'Manage backend AI providers and review usage returned by the service.', section: 'Administration', action: 'Configure AI' },
 quotations: { title: 'Quotation management', description: 'Compare supplier offers and choose your next step.', section: 'Trade operations', action: 'Request quotation' },
 deals: { title: 'AI deals', description: 'Review backend generated negotiations, accepted offers and deal exceptions.', section: 'Trade operations', action: 'Create deal' },
 orders: { title: 'Orders', description: 'Follow customer orders from accepted deal through fulfillment.', section: 'Trade operations', action: 'Create order' },
 transactions: { title: 'Transactions', description: 'Review digitally confirmed collections, settlements and financial exceptions.', section: 'Finance', action: 'Export transactions' },
 payouts: { title: 'Supplier payouts', description: 'Manage beneficiary records and provider supported payout requests.', section: 'Finance', action: 'Create payout' },
 tracking: { title: 'Track a shipment', description: 'View confirmed carrier and warehouse milestones for a tracking reference.', section: 'Trade operations', action: 'Track shipment' },
 exceptions: { title: 'Operational exceptions', description: 'Resolve the situations that require a person to intervene.', section: 'Workspace', action: 'Refresh exceptions' },
 'ai-activity': { title: 'AI activity', description: 'Review backend AI operations and their business outcomes.', section: 'Intelligence', action: 'View activity' },
} as const;
export type PageKey = keyof typeof pages;
export function canPreviewPage(role: Role, page: PageKey): boolean {
 const pagesByRole: Record<Role, readonly PageKey[]> = {
  'Super Admin': Object.keys(pages) as PageKey[],
  Operator: ['deals', 'orders', 'transactions', 'payouts', 'exceptions', 'warehouses', 'shipments', 'tracking', 'customers', 'suppliers', 'documents', 'analytics', 'reports', 'notifications', 'support', 'payments', 'ai-activity'],
  'Warehouse & Logistics Staff': ['warehouses', 'shipments', 'tracking', 'documents', 'notifications', 'support'],
  Customer: ['sourcing', 'deals', 'orders', 'payments', 'warehouses', 'shipments', 'tracking', 'quotations', 'documents', 'notifications', 'support'],
 };
 return pagesByRole[role]?.includes(page) ?? false;
}
