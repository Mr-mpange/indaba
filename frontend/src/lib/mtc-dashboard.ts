import { documents, requests, shipments, transactions, warehouses, type PageKey, type Role, type TradeRecord } from './mtc-data';

type Metric = { label: string; value: string; page: PageKey };
type DashboardProfile = {
  title: string; description: string; queue: string; page: PageKey;
  records: TradeRecord[]; metrics: Metric[]; actions: PageKey[]; shipments: TradeRecord[];
};
const metric = (label: string, value: number, page: PageKey): Metric => ({ label, value: String(value), page });
const financeRecords = transactions.filter(r => ['Supplier payment', 'RMB exchange'].includes(r.type));
const customerShipments = shipments.filter(r => r.company === 'Amani Trading Co.');
const customerPayments = transactions.filter(r => r.name === 'Amani Trading Co.');
const supplierRequests = requests.filter(r => r.id === 'SRC-0048');

export const roleDashboards: Record<Exclude<Role, 'Super Administrator'>, DashboardProfile> = {
  'Business Administrator': {
    title: 'Business administration overview', description: 'Customer activity, trade requests and payments across your business.',
    queue: 'Business activity', page: 'payments', records: transactions, shipments,
    metrics: [metric('Customer accounts in sample', new Set(transactions.map(r => r.name)).size, 'customers'), metric('Sourcing requests', requests.length, 'sourcing'), metric('Payments needing attention', financeRecords.filter(r => ['Pending', 'Review required'].includes(r.status)).length, 'verification'), metric('Active shipments', shipments.length, 'shipments')],
    actions: ['customers', 'reports', 'payments', 'users'],
  },
  'Operations Manager': {
    title: 'Operations overview', description: 'Coordinate sourcing, documents and the shipment queue.',
    queue: 'Operations queue', page: 'shipments', records: [...requests, ...shipments], shipments,
    metrics: [metric('Open sourcing requests', requests.filter(r => r.status !== 'Completed').length, 'sourcing'), metric('Active shipments', shipments.length, 'shipments'), metric('Delayed shipments', shipments.filter(r => r.status === 'Delayed').length, 'shipments'), metric('Documents for review', documents.filter(r => r.status === 'Review required').length, 'documents')],
    actions: ['sourcing', 'procurement', 'shipments', 'documents'],
  },
  'Procurement Officer': {
    title: 'Procurement overview', description: 'Sourcing specifications, supplier offers and purchase orders.',
    queue: 'Sourcing & procurement queue', page: 'procurement', records: requests, shipments: [],
    metrics: [metric('Open sourcing requests', requests.filter(r => r.status !== 'Completed').length, 'sourcing'), metric('Quotations ready', requests.filter(r => r.status === 'Quotations ready').length, 'quotations'), metric('Pending requests', requests.filter(r => r.status === 'Pending').length, 'procurement'), metric('Completed requests', requests.filter(r => r.status === 'Completed').length, 'procurement')],
    actions: ['sourcing', 'quotations', 'procurement', 'suppliers'],
  },
  'Finance Officer': {
    title: 'Finance overview', description: 'Supplier payments, receipt reviews and RMB exchange requests.',
    queue: 'Payment & exchange queue', page: 'payments', records: financeRecords, shipments: [],
    metrics: [metric('Supplier payments', financeRecords.filter(r => r.type === 'Supplier payment').length, 'payments'), metric('Receipts requiring review', financeRecords.filter(r => r.status === 'Review required').length, 'verification'), metric('Pending exchanges', financeRecords.filter(r => r.type === 'RMB exchange' && r.status === 'Pending').length, 'exchange'), metric('Verified payments', financeRecords.filter(r => r.status === 'Verified').length, 'payments')],
    actions: ['payments', 'verification', 'exchange', 'reports'],
  },
  'Logistics Officer': {
    title: 'Logistics overview', description: 'Shipment milestones, customs clearance and warehouse coordination.',
    queue: 'Shipment queue', page: 'shipments', records: shipments, shipments,
    metrics: [metric('Active shipments', shipments.length, 'shipments'), metric('In transit', shipments.filter(r => r.status === 'In transit').length, 'shipments'), metric('Customs clearance', shipments.filter(r => r.status === 'Customs clearance').length, 'shipments'), metric('Delayed shipments', shipments.filter(r => r.status === 'Delayed').length, 'shipments')],
    actions: ['shipments', 'warehouses', 'documents', 'messages'],
  },
  Customer: {
    title: 'Your trade overview', description: 'Amani Trading Co. · your payments, documents and shipments.',
    queue: 'Your payments', page: 'payments', records: customerPayments, shipments: customerShipments,
    metrics: [metric('Your supplier payments', customerPayments.length, 'payments'), metric('Your active shipments', customerShipments.length, 'shipments'), metric('Your verified payments', customerPayments.filter(r => r.status === 'Verified').length, 'payments'), metric('Your trade documents', documents.filter(r => r.id === 'DOC-001' || r.id === 'DOC-003').length, 'documents')],
    actions: ['sourcing', 'payments', 'shipments', 'messages'],
  },
  Supplier: {
    title: 'Your supplier overview', description: 'Guangzhou Suntech Energy · sourcing opportunities and quotations.',
    queue: 'Your sourcing opportunities', page: 'quotations', records: supplierRequests, shipments: [],
    metrics: [metric('Assigned sourcing requests', supplierRequests.length, 'sourcing'), metric('Quotations ready', supplierRequests.filter(r => r.status === 'Quotations ready').length, 'quotations'), metric('Pending requests', supplierRequests.filter(r => r.status === 'Pending').length, 'procurement'), metric('Completed requests', supplierRequests.filter(r => r.status === 'Completed').length, 'procurement')],
    actions: ['quotations', 'procurement', 'messages', 'documents'],
  },
  'Warehouse Partner': {
    title: 'Your warehouse overview', description: 'Guangzhou Trade Hub · warehouse coordination and outbound cargo.',
    queue: 'Your outbound cargo', page: 'shipments', records: shipments.filter(r => r.name.startsWith('Guangzhou')), shipments: shipments.filter(r => r.name.startsWith('Guangzhou')),
    metrics: [metric('Your warehouses', warehouses.filter(r => r.id === 'WH-01').length, 'warehouses'), metric('Outbound shipments', shipments.filter(r => r.name.startsWith('Guangzhou')).length, 'shipments'), metric('Cargo in transit', shipments.filter(r => r.name.startsWith('Guangzhou') && r.status === 'In transit').length, 'shipments'), metric('Cargo delayed', shipments.filter(r => r.name.startsWith('Guangzhou') && r.status === 'Delayed').length, 'shipments')],
    actions: ['warehouses', 'shipments', 'documents', 'messages'],
  },
};