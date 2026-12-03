export type BackendSession = {
  accessToken: string;
  refreshToken: string;
  expiresIn?: string;
  organisationId: string;
};

export type ApiRecord = { id: string; reference?: string; status?: string; createdAt?: string; updatedAt?: string; [key: string]: unknown };
export type RecordCollection<T extends ApiRecord = ApiRecord> = { items: T[]; total: number; page?: number; pageSize?: number };
export type DealRecord = ApiRecord & { customerId?: string | null; status: string; requirements?: unknown; offers?: unknown; acceptedPriceMinor?: string; currency?: string | null; orderId?: string | null };
export type OrderRecord = ApiRecord & { customerId: string; dealId: string; currency: string; totalMinor: string; status: string };
export type TransactionRecord = ApiRecord & { amountMinor: string; currency: string; source: string; externalReference: string; status: string; occurredAt: string };
export type DigitalPaymentRecord = ApiRecord & { orderId?: string; invoiceReference?: string; amountMinor: string; currency: string; status: 'AWAITING_PAYMENT' | 'PROCESSING' | 'CONFIRMED' | 'PARTIALLY_PAID' | 'FAILED' | 'EXPIRED' | 'REFUNDED'; provider?: string; checkoutUrl?: string };
export type ShipmentTrackingRecord = ApiRecord & { trackingId: string; lastConfirmedAt?: string; lastConfirmedLocation?: string; milestones: Array<{ name: string; status: string; occurredAt?: string }> };
export type OperationalExceptionRecord = ApiRecord & { severity: string; reason: string; resourceType: string; resourceId: string };

type ApiOptions = RequestInit & { retry?: boolean };

const API_BASE = (() => { const url = new URL(import.meta.env["VITE_MTC_API_URL"] || 'http://127.0.0.1:3000/api/v1'); if (url.hostname === 'localhost') url.hostname = '127.0.0.1'; return url.toString().replace(/\/$/, ''); })();
const ACCESS_KEY = 'mtc.accessToken';
const REFRESH_KEY = 'mtc.refreshToken';
let refreshInFlight: Promise<boolean> | null = null;

function read(key: string) { return typeof window === 'undefined' ? null : window.localStorage.getItem(key); }
function writeSession(session: BackendSession) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(ACCESS_KEY, session.accessToken);
  window.localStorage.setItem(REFRESH_KEY, session.refreshToken);
  window.dispatchEvent(new Event('mtc:session-change'));
}
export function clearBackendSession() {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(ACCESS_KEY);
  window.localStorage.removeItem(REFRESH_KEY);
  window.dispatchEvent(new Event('mtc:session-change'));
}

async function refreshSession() {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const refreshToken = read(REFRESH_KEY);
    if (!refreshToken) return false;
    const response = await fetch(`${API_BASE}/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken }) });
    if (!response.ok) { clearBackendSession(); return false; }
    writeSession(await response.json() as BackendSession);
    return true;
  })().finally(() => { refreshInFlight = null; });
  return refreshInFlight;
}

export async function mtcApi<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const { retry = true, headers: supplied, ...init } = options;
  const headers = new Headers(supplied);
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  const token = read(ACCESS_KEY);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (response.status === 401 && retry) {
    if (await refreshSession()) return mtcApi<T>(path, { ...options, retry: false });
    // A request that cannot refresh is no longer authenticated. Clear the
    // stale access token so the route guard can return the user to sign-in.
    clearBackendSession();
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { message?: string | string[] } | null;
    const message = Array.isArray(body?.message) ? body.message.join(', ') : body?.message;
    throw new Error(message || `MTC Global API request failed (${response.status})`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const mtcAuth = {
  currentUserId() {
    const token = read(ACCESS_KEY);
    if (!token) return null;
    try {
      const payload = token.split('.')[1];
      if (!payload) return null;
      const decoded = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { userId?: string };
      return decoded.userId ?? null;
    } catch { return null; }
  },
  async login(email: string, password: string) {
    const session = await mtcApi<BackendSession & { mfaRequired?: boolean }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }), retry: false });
    if (!session.mfaRequired) writeSession(session);
    return session;
  },
  async register(email: string, password: string, name: string, organisationName: string) {
    const session = await mtcApi<BackendSession>('/auth/register', { method: 'POST', body: JSON.stringify({ email, password, name, organisationName }) });
    writeSession(session);
    return session;
  },
  async forgotPassword(email: string) { return mtcApi<{ accepted: boolean }>('/auth/password-reset/request', { method: 'POST', body: JSON.stringify({ email }) }); },
  async resetPassword(token: string, password: string) { return mtcApi<{ reset: boolean }>('/auth/password-reset/confirm', { method: 'POST', body: JSON.stringify({ token, password }) }); },
  async logout() {
    try { await mtcApi('/auth/logout', { method: 'POST' }); } finally { clearBackendSession(); }
  },
};

export type Organisation = { id: string; name: string; memberships?: Array<{ user: { id: string; name: string; email: string }; role: { name: string; permissions: string[] } }> };
export const mtcDataApi = {
  organisation: () => mtcApi<Organisation>('/organisations/current'),
  summary: () => mtcApi<{ customers: number; suppliers: number; sourcingRequests: number; paymentReceipts: number; shipments: number }>('/reports/summary'),
  sourcing: (query = '') => mtcApi<{ requests: any[]; total: number }>(`/sourcing-requests${query}`),
  createSourcing: (body: { title: string; description: string; quantity?: number; budgetMinor?: string; currency?: string }) => mtcApi<any>('/sourcing-requests', { method: 'POST', body: JSON.stringify(body) }),
  warehouses: (query = '') => mtcApi<{ warehouses: any[]; total: number }>(`/warehouses/search/available${query}`),
  assignedWarehouses: () => mtcApi<{ warehouses: any[]; total: number }>('/warehouses/assigned'),
  shipments: (query = '') => mtcApi<{ shipments: any[]; total: number }>(`/shipments${query}`),
  payments: (query = '') => mtcApi<{ payments: any[]; total: number }>(`/supplier-payments${query}`),
  exchanges: (query = '') => mtcApi<{ requests: any[]; total: number }>(`/exchange-requests${query}`),
  suppliers: (query = '') => mtcApi<{ suppliers: any[]; total: number }>(`/suppliers${query}`),
  customers: (query = '') => mtcApi<{ customers: any[]; total: number }>(`/customers${query}`),
  createCustomer: (body: { name: string; businessName?: string }) => mtcApi<any>('/customers', { method: 'POST', body: JSON.stringify(body) }),
  createSupplier: (body: { legalName: string; country: string; contactEmail?: string }) => mtcApi<any>('/suppliers', { method: 'POST', body: JSON.stringify(body) }),
  purchaseOrders: (query = '') => mtcApi<{ purchaseOrders: any[]; total: number }>(`/purchase-orders${query}`),
  createPurchaseOrder: (body: { reference: string; currency: string; totalMinor: string; items: string }) => mtcApi<any>('/purchase-orders', { method: 'POST', body: JSON.stringify(body) }),
  createSupplierPayment: (body: { amountMinor: string; currency: string; purpose: string; beneficiary: string }) => mtcApi<any>('/supplier-payments', { method: 'POST', body: JSON.stringify(body) }),
  createShipment: (body: { reference: string; origin: string; destination: string; cargo: string }) => mtcApi<any>('/shipments', { method: 'POST', body: JSON.stringify(body) }),
  notifications: (query = '') => mtcApi<{ notifications: any[]; total: number }>(`/notifications${query}`),
  documents: (query = '') => mtcApi<{ documents: any[]; total: number }>(`/documents/search${query}`),
  analytics: (query = '') => mtcApi<any>(`/reports/analytics${query}`),
  members: (query = '') => mtcApi<{ members: any[]; total: number }>(`/admin/members${query}`),
  securityEvents: (query = '') => mtcApi<{ events: any[]; total: number }>(`/admin/security-events${query}`),
  auditEvents: (query = '') => mtcApi<{ events: any[]; total: number }>(`/admin/audit-events${query}`),
  roles: () => mtcApi<any[]>('/admin/roles'),
  createRole: (body: { name: string; permissions: string[] }) => mtcApi<any>('/admin/roles', { method: 'POST', body: JSON.stringify(body) }),
  createMember: (body: { name: string; email: string; password: string; roleId: string }) => mtcApi<any>('/admin/members', { method: 'POST', body: JSON.stringify(body) }),
  updateMember: (id: string, body: { name: string; email: string; roleId: string }) => mtcApi<any>(`/admin/members/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  setMemberStatus: (id: string, status: 'ACTIVE' | 'SUSPENDED' | 'DISABLED') => mtcApi<any>(`/admin/members/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) }),
  aiUsage: (query = '') => mtcApi<any>(`/ai/providers/usage${query}`),
  aiProviders: () => mtcApi<any[]>('/ai/providers'),
  snippeStatus: () => mtcApi<{ id?: string; integrationType: string; status: string; enabled: boolean; hasApiKey: boolean; hasWebhookSecret: boolean; lastTestedAt?: string | null; lastError?: string | null }>('/integrations/snippe/status'),
  configureSnippe: (input: { enabled: boolean }) => mtcApi<any>('/integrations/snippe/configure', { method: 'POST', body: JSON.stringify(input) }),
  testSnippe: () => mtcApi<any>('/integrations/snippe/test', { method: 'POST' }),
  aiAssignments: () => mtcApi<any[]>('/ai/providers/features'),
  configureAiProvider: (body: { name: string; providerType: string; baseUrl: string; apiKey: string; model: string; capabilities: string }) => mtcApi<any[]>('/ai/providers', { method: 'POST', body: JSON.stringify(body) }),
  testAiInference: (id: string) => mtcApi<any>(`/ai/providers/${id}/inference-test`, { method: 'POST' }),
  assignAiFeature: (id: string, feature: string, model: string) => mtcApi<any>(`/ai/providers/${id}/features`, { method: 'POST', body: JSON.stringify({ feature, model }) }),
  settings: () => mtcApi<any>('/admin/settings'),
  saveSetting: (key: string, value: string) => mtcApi<any>('/admin/settings', { method: 'POST', body: JSON.stringify({ key, value }) }),
  support: (query = '') => mtcApi<{ tickets: any[]; total: number }>(`/admin/support${query}`),
  createSupport: (subject: string, description: string) => mtcApi<any>('/admin/support', { method: 'POST', body: JSON.stringify({ subject, description }) }),
  quotations: (requestId: string) => mtcApi<any>(`/sourcing-requests/${requestId}/quotations`),
  compareQuotations: (requestId: string) => mtcApi<any>(`/sourcing-requests/${requestId}/quotations/compare`),
  uploadDocument: (file: File, classification = 'OTHER') => { const body = new FormData(); body.append('file', file); body.append('classification', classification); return mtcApi<any>('/documents/upload', { method: 'POST', body }); },
  createExchange: (body: { fromCurrency: string; toCurrency: string; sourceAmountMinor: string; indicativeRate: string; feeMinor: string; quoteExpiresAt: string; idempotencyKey?: string }) => mtcApi<any>('/exchange-requests', { method: 'POST', body: JSON.stringify(body) }),
  createWarehouseEnquiry: (body: { city?: string; country?: string; requestedSqm: string; startAt: string; endAt: string; currency: string; requirements?: string }) => mtcApi<any>('/warehouses/enquiries', { method: 'POST', body: JSON.stringify(body) }),
  warehouseEnquiries: () => mtcApi<any>('/warehouses/enquiries'),
  warehouseRecommendations: (id: string) => mtcApi<any>(`/warehouses/enquiries/${id}/recommendations`),
  assignWarehouseEnquiry: (id: string, warehouseId: string) => mtcApi<any>(`/warehouses/enquiries/${id}/assign`, { method: 'POST', body: JSON.stringify({ warehouseId }) }),
  transitionWarehouseBooking: (id: string, status: 'APPROVED' | 'REJECTED') => mtcApi<any>(`/warehouse-bookings/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) }),
};

/** Typed contracts for business modules that are being connected to the revised NestJS API. */
export const tradeApi = {
  // These paths and response envelopes follow the generated NestJS OpenAPI
  // contract. The trade automation records currently live under /whatsapp.
  deals: (query = '') => mtcApi<RecordCollection<DealRecord>>(`/whatsapp/deals${query}`),
  orders: (query = '') => mtcApi<RecordCollection<OrderRecord>>(`/whatsapp/orders${query}`),
  transactions: async (query = '') => {
    const result = await mtcApi<{ transactions: TransactionRecord[]; total: number; page: number; pageSize: number }>(`/reconciliation/transactions${query}`);
    return { ...result, items: result.transactions };
  },
  payouts: async (query = '') => {
    const result = await mtcApi<{ requests: ApiRecord[]; total: number; page: number; pageSize: number }>(`/supplier-payments${query}`);
    return { ...result, items: result.requests };
  },
  exceptions: (query = '') => mtcApi<RecordCollection<OperationalExceptionRecord>>(`/whatsapp/exceptions${query}`),
  aiActivity: (query = '') => mtcApi<RecordCollection>(`/whatsapp/activity${query}`),
  trackShipment: (trackingId: string) => mtcApi<ShipmentTrackingRecord>(`/shipments/track/${encodeURIComponent(trackingId)}`),
  payments: (query = '') => mtcApi<RecordCollection<DigitalPaymentRecord>>(`/payments${query}`),
  snippeInvoices: () => mtcApi<Array<{ id: string; reference: string; orderId: string | null; orderReference: string | null; currency: string; totalMinor: string; paidMinor: string; outstandingMinor: string; status: string; customer?: { name: string; phone?: string | null; email?: string | null } }>>('/payments/snippe/invoices'),
  initiateMobileMoney: (input: { invoiceId: string; phoneNumber: string; authorized: true; idempotencyKey: string }) => mtcApi<any>('/payments/snippe/mobile-money', { method: 'POST', body: JSON.stringify(input) }),
  createSnippeCheckout: (input: { invoiceId: string; authorized: true }) => mtcApi<any>('/payments/snippe/checkout', { method: 'POST', body: JSON.stringify(input) }),
  snippePaymentStatus: (id: string) => mtcApi<any>(`/payments/snippe/status/${encodeURIComponent(id)}`),
  paymentMethods: () => mtcApi<{ provider: 'SNIPPE'; enabled: boolean; status: string; currency: 'TZS'; methods: string[]; checkout: boolean; reason: string | null }>('/payments/snippe/availability'),
  resolveException: (id: string, resolution: string) => mtcApi<OperationalExceptionRecord>(`/whatsapp/exceptions/${encodeURIComponent(id)}/resolve`, { method: 'POST', body: JSON.stringify({ resolution }) }),
};
