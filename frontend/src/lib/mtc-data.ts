export const roles = ['Super Administrator', 'Business Administrator', 'Operations Manager', 'Procurement Officer', 'Finance Officer', 'Logistics Officer', 'Customer', 'Supplier', 'Warehouse Partner'] as const;
export type Role = typeof roles[number];
export type TradeRecord = { id: string; name: string; company: string; type: string; amount: string; status: string; date: string; };
export const transactions: TradeRecord[] = [
 { id: 'MTC-2026-0842', name: 'Amani Trading Co.', company: 'Dar es Salaam, Tanzania', type: 'Supplier payment', amount: '¥ 48,500.00', status: 'Verified', date: 'Nov 27, 2026' },
 { id: 'MTC-2026-0841', name: 'Kilimo Supplies Ltd.', company: 'Arusha, Tanzania', type: 'Product sourcing', amount: '$ 12,750.00', status: 'In progress', date: 'Nov 27, 2026' },
 { id: 'MTC-2026-0840', name: 'East Africa Electronics', company: 'Dar es Salaam, Tanzania', type: 'RMB exchange', amount: '¥ 125,000.00', status: 'Pending', date: 'Nov 26, 2026' },
 { id: 'MTC-2026-0839', name: 'Neema Enterprises', company: 'Mwanza, Tanzania', type: 'International logistics', amount: '$ 4,280.00', status: 'Completed', date: 'Nov 26, 2026' },
 { id: 'MTC-2026-0838', name: 'Juma & Sons', company: 'Zanzibar, Tanzania', type: 'Supplier payment', amount: '¥ 32,400.00', status: 'Review required', date: 'Nov 25, 2026' },
 { id: 'MTC-2026-0837', name: 'Safari Home Ltd.', company: 'Dodoma, Tanzania', type: 'Product sourcing', amount: '$ 8,900.00', status: 'Pending', date: 'Nov 25, 2026' },
];
export const revenue = [
 { month: 'Jun', revenue: 36, previous: 24 }, { month: 'Jul', revenue: 46, previous: 32 }, { month: 'Aug', revenue: 40, previous: 29 }, { month: 'Sep', revenue: 65, previous: 38 }, { month: 'Oct', revenue: 54, previous: 46 }, { month: 'Nov', revenue: 84, previous: 55 },
];
export const requests = [
 { id: 'SRC-0048', name: 'Solar panels · 550W monocrystalline', company: 'Kilimo Supplies Ltd.', type: 'Energy & electrical', amount: '$ 12,750', status: 'Quotations ready', date: 'Nov 27, 2026' },
 { id: 'SRC-0047', name: 'Commercial kitchen equipment', company: 'Safari Home Ltd.', type: 'Machinery', amount: '$ 8,900', status: 'In progress', date: 'Nov 26, 2026' },
 { id: 'SRC-0046', name: 'Android smartphones · 128GB', company: 'East Africa Electronics', type: 'Consumer electronics', amount: '$ 24,000', status: 'Pending', date: 'Nov 25, 2026' },
 { id: 'SRC-0045', name: 'Cotton fabric · 240 GSM', company: 'Neema Enterprises', type: 'Textiles', amount: '$ 6,400', status: 'Completed', date: 'Nov 24, 2026' },
];
export const suppliers = [
 { id: 'SUP-0012', name: 'Guangzhou Suntech Energy', company: 'Guangzhou, Guangdong', type: 'Solar & energy', amount: '4.9 / 5', status: 'Verified', date: '98% on-time delivery' },
 { id: 'SUP-0013', name: 'Shenzhen Digital Industries', company: 'Shenzhen, Guangdong', type: 'Electronics', amount: '4.8 / 5', status: 'Verified', date: '96% on-time delivery' },
 { id: 'SUP-0014', name: 'Yiwu Global Textiles', company: 'Yiwu, Zhejiang', type: 'Textiles & apparel', amount: '4.7 / 5', status: 'Pending', date: '94% on-time delivery' },
];
export const shipments = [
 { id: 'SHP-2026-0128', name: 'Guangzhou → Dar es Salaam', company: 'Amani Trading Co.', type: 'Sea freight · 40 ft container', amount: '1,240 kg', status: 'In transit', date: 'Dec 08, 2026' },
 { id: 'SHP-2026-0127', name: 'Shenzhen → Dar es Salaam', company: 'East Africa Electronics', type: 'Air freight · consolidated', amount: '320 kg', status: 'Customs clearance', date: 'Nov 30, 2026' },
 { id: 'SHP-2026-0126', name: 'Yiwu → Zanzibar', company: 'Neema Enterprises', type: 'Sea freight · 20 ft container', amount: '860 kg', status: 'Delayed', date: 'Dec 12, 2026' },
];
export const warehouses = [
 { id: 'WH-01', name: 'Guangzhou Trade Hub', city: 'Guangzhou', district: 'Baiyun District', space: '2,500 m²', price: 24, category: 'General storage', amenities: ['24/7 security', 'Climate control', 'Cargo consolidation'] },
 { id: 'WH-02', name: 'Shenzhen Logistics Centre', city: 'Shenzhen', district: 'Longgang District', space: '1,800 m²', price: 32, category: 'Electronics', amenities: ['24/7 security', 'Loading docks', 'Inventory management'] },
 { id: 'WH-03', name: 'Yiwu Consolidation Warehouse', city: 'Yiwu', district: 'International Trade City', space: '3,200 m²', price: 18, category: 'General storage', amenities: ['Cargo consolidation', 'Packing service', 'Loading docks'] },
];
export const notifications = [
 { title: 'Payment requires your review', detail: 'Juma & Sons · amount mismatch detected', time: '5 min ago', type: 'warning' },
 { title: 'New sourcing request received', detail: 'Kilimo Supplies · 550W solar panels', time: '18 min ago', type: 'sourcing' },
 { title: 'Shipment milestone updated', detail: 'SHP-0128 · departed Guangzhou port', time: '42 min ago', type: 'logistics' },
 { title: '3 supplier quotations are ready', detail: 'Review quotations for SRC-0048', time: '1 hour ago', type: 'sourcing' },
];
export const conversations = [
 { name: 'Li Wei', company: 'Guangzhou Suntech Energy', initials: 'LW', message: 'The updated quotation is ready for your review.', time: '10:42', language: 'Mandarin', unread: 2 },
 { name: 'Amani Trading Co.', company: 'Customer · Tanzania', initials: 'AT', message: 'Asante! When will the shipment arrive?', time: '09:18', language: 'Swahili', unread: 1 },
 { name: 'MTC Logistics Team', company: 'Operations · Internal', initials: 'ML', message: 'Container documents have been uploaded.', time: 'Yesterday', language: 'English', unread: 0 },
];
export const documents = [
 { id: 'DOC-001', name: 'Commercial invoice — Amani Trading', company: 'INV-2026-042 · PDF · 245 KB', type: 'Commercial invoice', amount: 'Version 2', status: 'Approved', date: 'Nov 27, 2026' },
 { id: 'DOC-002', name: 'Payment receipt — Juma & Sons', company: 'PAY-2026-038 · PNG · 1.2 MB', type: 'Payment receipt', amount: 'Version 1', status: 'Review required', date: 'Nov 26, 2026' },
 { id: 'DOC-003', name: 'Bill of lading — SHP-0128', company: 'BL-2026-128 · PDF · 380 KB', type: 'Bill of lading', amount: 'Version 1', status: 'Approved', date: 'Nov 25, 2026' },
];
export const pages = {
 sourcing: { title: 'Product sourcing', description: 'From an idea to the right supplier. Manage every sourcing request.', section: 'Trade operations', action: 'New sourcing request' },
 suppliers: { title: 'Supplier directory', description: 'Your network of trusted suppliers across China.', section: 'Trade operations', action: 'Add supplier' },
 procurement: { title: 'Procurement orders', description: 'Keep quotations, purchase orders and approvals moving.', section: 'Trade operations', action: 'Create purchase order' },
 payments: { title: 'Supplier payments', description: 'A clear view of every payment, beneficiary and transaction.', section: 'Finance', action: 'Request payment' },
 verification: { title: 'Payment verification', description: 'Review receipts with clarity. Confidence is not confirmation of funds.', section: 'Finance', action: 'Upload receipt' },
 exchange: { title: 'RMB exchange', description: 'Plan your supplier payments with transparent currency estimates.', section: 'Finance', action: 'Request exchange' },
 warehouses: { title: 'Warehouse finder', description: 'Find the right space for your goods, closer to your suppliers.', section: 'Trade operations', action: 'Request storage' },
 shipments: { title: 'Logistics & shipments', description: 'Every shipment. Every milestone. One connected view.', section: 'Trade operations', action: 'Create shipment' },
 messages: { title: 'Communication centre', description: 'Keep customers, suppliers and your team on the same page.', section: 'Workspace', action: 'New conversation' },
 documents: { title: 'Document intelligence', description: 'Your trade documents, organised and ready for review.', section: 'Workspace', action: 'Upload document' },
 copilot: { title: 'AI workspace', description: 'A smarter perspective on your international trade operations.', section: 'Intelligence', action: 'New conversation' },
 analytics: { title: 'Business analytics', description: 'Turn your trade activity into clearer business decisions.', section: 'Intelligence', action: 'Export report' },
 reports: { title: 'Reports & templates', description: 'Professional reports for every part of your business.', section: 'Intelligence', action: 'Generate report' },
 customers: { title: 'Customer management', description: 'Manage customer relationships and business accounts.', section: 'Administration', action: 'Add customer' },
 users: { title: 'Users & roles', description: 'Manage organisation accounts, access, and assigned roles.', section: 'Administration', action: 'Add user' },
 settings: { title: 'Settings', description: 'Manage your profile, business preferences and workspace.', section: 'Administration', action: 'Save changes' },
 notifications: { title: 'Notifications', description: 'Stay connected to the work that needs your attention.', section: 'Workspace', action: 'Mark all as read' },
 support: { title: 'Support centre', description: 'We are here to keep your trade journey moving.', section: 'Workspace', action: 'Create ticket' },
 integrations: { title: 'Integrations', description: 'Plan future connections. No external services are connected.', section: 'Administration', action: 'Request integration' },
 security: { title: 'Security & audit', description: 'Review live organisation security events and auditable account activity.', section: 'Administration', action: 'Export audit log' },
 'ai-usage': { title: 'AI usage & configuration', description: 'Illustrative request volumes, feature usage and model configuration.', section: 'Administration', action: 'Configure models' },
 quotations: { title: 'Quotation management', description: 'Compare supplier offers and choose your next step.', section: 'Trade operations', action: 'Request quotation' },
} as const;
export type PageKey = keyof typeof pages;
export function recordsForPage(page: PageKey): TradeRecord[] {
 if (page === 'sourcing' || page === 'quotations' || page === 'procurement') return requests;
 if (page === 'suppliers') return suppliers;
 if (page === 'shipments') return shipments;
 if (page === 'documents' || page === 'reports') return documents;
 return transactions;
}
export function simulateReply(text: string): string {
 const q = text.toLowerCase();
 if (q.includes('payment') || q.includes('receipt')) return 'There are 3 receipts awaiting manual review. Juma & Sons has an amount mismatch: the receipt shows ¥32,400, while the illustrative transaction record shows ¥30,400. Review the original document and trusted transaction record before deciding. Extraction confidence does not confirm receipt of funds.';
 if (q.includes('warehouse')) return 'Guangzhou Trade Hub is an illustrative match for general cargo: 2,500 m² of space, cargo consolidation and 24/7 security. Estimated storage is ¥24/m²/month. Availability and pricing must be confirmed with the warehouse partner.';
 if (q.includes('ship')) return 'Shipment SHP-2026-0128 is shown in transit from Guangzhou to Dar es Salaam, with an illustrative arrival of 8 December. SHP-2026-0126 has a potential delay and needs a logistics review. These are simulated milestones, not live carrier updates.';
 if (q.includes('solar') || q.includes('supplier') || q.includes('product')) return 'I have structured your request for supplier review. Guangzhou Suntech Energy is an illustrative match for 550W monocrystalline solar panels, with an estimated unit price of $68–$82 and MOQ of 100 units. Confirm specifications, quantity, certifications and delivery terms before requesting a quotation.';
 return 'Your illustrative trade overview shows 48 active sourcing requests, 24 shipments in transit and 3 payment receipts requiring review. Prioritise the payment review queue and the delayed Yiwu shipment. I can help organise specifications, compare quotations or prepare a shipment summary. All results are simulated.';
}
export function canPreviewPage(role: Role, page: PageKey): boolean {
 const pagesByRole: Record<Role, readonly PageKey[]> = {
  'Super Administrator': Object.keys(pages) as PageKey[],
  'Business Administrator': Object.keys(pages) as PageKey[],
  'Operations Manager': ['sourcing', 'suppliers', 'procurement', 'warehouses', 'shipments', 'quotations', 'customers', 'documents', 'messages', 'analytics', 'reports', 'notifications', 'support', 'copilot', 'settings'],
  'Procurement Officer': ['sourcing', 'suppliers', 'procurement', 'quotations', 'documents', 'messages', 'notifications', 'support', 'copilot', 'settings', 'reports', 'analytics'],
  'Finance Officer': ['payments', 'verification', 'exchange', 'documents', 'messages', 'notifications', 'support', 'copilot', 'settings', 'reports', 'analytics'],
  'Logistics Officer': ['shipments', 'warehouses', 'documents', 'messages', 'notifications', 'support', 'copilot', 'settings', 'reports'],
  Customer: ['sourcing', 'payments', 'exchange', 'warehouses', 'shipments', 'quotations', 'messages', 'documents', 'notifications', 'support', 'copilot', 'settings'],
  Supplier: ['sourcing', 'quotations', 'procurement', 'messages', 'documents', 'notifications', 'support', 'copilot', 'settings'],
  'Warehouse Partner': ['warehouses', 'shipments', 'messages', 'documents', 'notifications', 'support', 'copilot', 'settings'],
 };
 return pagesByRole[role]?.includes(page) ?? false;
}
