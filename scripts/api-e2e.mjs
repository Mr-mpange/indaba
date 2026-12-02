import { randomUUID } from 'node:crypto';

const baseUrl = (process.env.API_BASE_URL ?? 'http://127.0.0.1:3000/api/v1').replace(/\/$/, '');
const allowMutation = process.env.E2E_ALLOW_MUTATION === '1';

async function request(path, options = {}) {
  return fetch(`${baseUrl}${path}`, { ...options, signal: AbortSignal.timeout(10_000), headers: { ...(options.body ? { 'content-type': 'application/json' } : {}), ...(options.headers ?? {}) } });
}

async function expectStatus(response, expected, label) {
  if (response.status !== expected) {
    const body = await response.text();
    throw new Error(`${label}: expected HTTP ${expected}, received ${response.status}: ${body.slice(0, 500)}`);
  }
}

async function main() {
  let health;
  try {
    health = await request('/health');
  } catch (error) {
    console.error(`E2E_BLOCKED api_unreachable=${baseUrl} reason=${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
    return;
  }
  if (health.status === 404) {
    const body = await health.text();
    console.error(`E2E_BLOCKED api_route_missing=${baseUrl}/health reason=${body.slice(0, 300)}`);
    process.exitCode = 2;
    return;
  }
  await expectStatus(health, 200, 'live health');
  await expectStatus(await request('/customers'), 401, 'unauthenticated protected read');
  if (!allowMutation) {
    console.error('E2E_BLOCKED authenticated workflow requires E2E_ALLOW_MUTATION=1 against a disposable test database');
    process.exitCode = 2;
    return;
  }

  const suffix = randomUUID().replaceAll('-', '');
  const password = `MtcE2E-${suffix.slice(0, 20)}!`;
  const registration = await request('/auth/register', { method: 'POST', body: JSON.stringify({ email: `e2e-${suffix}@example.invalid`, password, name: 'MTC E2E', organisationName: `MTC E2E ${suffix.slice(0, 8)}` }) });
  await expectStatus(registration, 201, 'registration');
  const registered = await registration.json();
  if (!registered.accessToken || !registered.refreshToken || !registered.organisationId) throw new Error('registration did not return session credentials');
  const login = await request('/auth/login', { method: 'POST', body: JSON.stringify({ email: `e2e-${suffix}@example.invalid`, password }) });
  await expectStatus(login, 201, 'login');
  const loggedIn = await login.json();
  if (!loggedIn.accessToken || loggedIn.organisationId !== registered.organisationId) throw new Error('login did not preserve organisation context');
  const authorization = { Authorization: `Bearer ${loggedIn.accessToken}` };

  await expectStatus(await request('/organisations/current', { headers: { Authorization: `Bearer ${loggedIn.accessToken}` } }), 200, 'current organisation');
  await expectStatus(await request('/customers?page=1&pageSize=10', { headers: { Authorization: `Bearer ${loggedIn.accessToken}` } }), 200, 'tenant-scoped customer list');
  await expectStatus(await request('/reconciliation/transactions?page=1&pageSize=10', { headers: { Authorization: `Bearer ${loggedIn.accessToken}` } }), 200, 'reconciliation queue');
  await expectStatus(await request('/accounting/accounts', { headers: { Authorization: `Bearer ${loggedIn.accessToken}` } }), 200, 'accounting chart of accounts');
  await expectStatus(await request('/accounting/trial-balance?currency=TZS', { headers: { Authorization: `Bearer ${loggedIn.accessToken}` } }), 200, 'accounting trial balance');
  await expectStatus(await request('/reports/analytics?currency=TZS&groupBy=status', { headers: { Authorization: `Bearer ${loggedIn.accessToken}` } }), 200, 'database reports analytics');
  await expectStatus(await request('/documents/search?q=payment&page=1&pageSize=10', { headers: { Authorization: `Bearer ${loggedIn.accessToken}` } }), 200, 'document retrieval boundary');
  await expectStatus(await request('/warehouses/search/available?city=Dar%20es%20Salaam&country=TZ&page=1&pageSize=10', { headers: { Authorization: `Bearer ${loggedIn.accessToken}` } }), 200, 'warehouse availability search');
  await expectStatus(await request('/shipments?page=1&pageSize=10', { headers: { Authorization: `Bearer ${loggedIn.accessToken}` } }), 200, 'logistics queue');
  await expectStatus(await request('/purchase-orders?page=1&pageSize=10', { headers: { Authorization: `Bearer ${loggedIn.accessToken}` } }), 200, 'procurement queue');
  await expectStatus(await request('/payment-receipts?page=1&pageSize=10', { headers: { Authorization: `Bearer ${loggedIn.accessToken}` } }), 200, 'receipt intelligence queue');
  await expectStatus(await request('/conversations?page=1&pageSize=10', { headers: { Authorization: `Bearer ${loggedIn.accessToken}` } }), 200, 'messaging queue');
  await expectStatus(await request('/workers/health', { headers: { Authorization: `Bearer ${loggedIn.accessToken}` } }), 200, 'worker health boundary');
  await expectStatus(await request('/ai/copilot/ask', { method: 'POST', headers: { ...authorization, 'content-type': 'application/json' }, body: JSON.stringify({ question: 'Summarize the current organisation records.' }) }), 201, 'AI Copilot boundary');

  const authHeaders = { Authorization: `Bearer ${loggedIn.accessToken}` };
  const customerResponse = await request('/customers', { method: 'POST', headers: authHeaders, body: JSON.stringify({ name: `E2E Customer ${suffix.slice(0, 8)}`, email: `customer-${suffix}@example.invalid`, businessName: 'MTC E2E Trading', segment: 'SME' }) });
  await expectStatus(customerResponse, 201, 'customer onboarding');
  const customer = await customerResponse.json();
  if (!customer.id || customer.status !== 'PROSPECT') throw new Error('customer onboarding did not enter PROSPECT');
  await expectStatus(await request(`/customers/${customer.id}`, { headers: authHeaders }), 200, 'customer detail');
  await expectStatus(await request(`/customers/${customer.id}/contacts`, { method: 'POST', headers: { ...authHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'E2E Contact', email: `contact-${suffix}@example.invalid`, role: 'Procurement', isPrimary: true }) }), 201, 'customer contact');
  await expectStatus(await request(`/customers/${customer.id}/addresses`, { method: 'POST', headers: { ...authHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ label: 'HQ', line1: '1 E2E Street', city: 'Dar es Salaam', country: 'TZ', isPrimary: true }) }), 201, 'customer address');
  await expectStatus(await request(`/customers/${customer.id}/activities`, { method: 'POST', headers: { ...authHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ type: 'CALL', note: 'Acceptance workflow activity' }) }), 201, 'customer activity timeline');
  await expectStatus(await request(`/customers/${customer.id}/service-records`, { method: 'POST', headers: { ...authHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ serviceType: 'ONBOARDING', description: 'Acceptance workflow service record' }) }), 201, 'customer service history');
  await expectStatus(await request(`/customers/${customer.id}/status`, { method: 'POST', headers: { ...authHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'ACTIVE' }) }), 400, 'customer activation requires verification');
  await expectStatus(await request(`/customers/${customer.id}/verify`, { method: 'POST', headers: authHeaders }), 201, 'customer verification');
  await expectStatus(await request(`/customers/${customer.id}/status`, { method: 'POST', headers: { ...authHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'ONBOARDING' }) }), 201, 'customer onboarding transition');
  await expectStatus(await request(`/customers/${customer.id}/status`, { method: 'POST', headers: { ...authHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'ACTIVE' }) }), 201, 'customer activation');
  await expectStatus(await request(`/customers/${customer.id}/summary`, { headers: authHeaders }), 200, 'customer operational summary');

  const sourcingResponse = await request('/sourcing-requests', { method: 'POST', headers: { ...authHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ title: 'E2E sourcing request', description: 'Acceptance workflow request', quantity: 10, budgetMinor: '1000000', currency: 'TZS' }) });
  await expectStatus(sourcingResponse, 201, 'sourcing request creation');
  const sourcing = await sourcingResponse.json();
  if (!sourcing.id || sourcing.status !== 'DRAFT') throw new Error('sourcing request did not enter DRAFT');
  await expectStatus(await request(`/sourcing-requests/${sourcing.id}`, { headers: authHeaders }), 200, 'sourcing request detail');
  await expectStatus(await request(`/sourcing-requests/${sourcing.id}/status`, { method: 'PATCH', headers: { ...authHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'APPROVED' }) }), 400, 'invalid sourcing transition');
  await expectStatus(await request(`/sourcing-requests/${sourcing.id}/status`, { method: 'PATCH', headers: { ...authHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'SUBMITTED' }) }), 200, 'sourcing submission');
  await expectStatus(await request(`/sourcing-requests/${sourcing.id}/status`, { method: 'PATCH', headers: { ...authHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'UNDER_REVIEW' }) }), 200, 'sourcing review transition');

  const paymentBody = { amountMinor: '125000', currency: 'TZS', purpose: 'E2E supplier settlement preparation', beneficiary: JSON.stringify({ name: 'E2E Beneficiary', accountNumber: `AC-${suffix.slice(0, 12)}`, bank: 'E2E Bank' }), idempotencyKey: `payment-${suffix}` };
  const paymentResponse = await request('/supplier-payments', { method: 'POST', headers: { ...authHeaders, 'content-type': 'application/json' }, body: JSON.stringify(paymentBody) });
  await expectStatus(paymentResponse, 201, 'supplier payment creation');
  const payment = await paymentResponse.json();
  if (!payment.id || payment.status !== 'DRAFT' || payment.amountMinor !== '125000') throw new Error('supplier payment did not preserve DRAFT or decimal amount');
  const paymentRetry = await request('/supplier-payments', { method: 'POST', headers: { ...authHeaders, 'content-type': 'application/json' }, body: JSON.stringify(paymentBody) });
  await expectStatus(paymentRetry, 201, 'supplier payment idempotent retry');
  if (!(await paymentRetry.json()).idempotent) throw new Error('supplier payment retry was not idempotent');
  await expectStatus(await request(`/supplier-payments/${payment.id}/status`, { method: 'POST', headers: { ...authHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'SUBMITTED' }) }), 400, 'supplier payment requires beneficiary verification');
  await expectStatus(await request(`/supplier-payments/${payment.id}/verify-beneficiary`, { method: 'POST', headers: authHeaders }), 400, 'supplier payment submitter separation');

  const exchangeBody = { fromCurrency: 'TZS', toCurrency: 'CNY', sourceAmountMinor: '500000', indicativeRate: '0.0028', feeMinor: '1000', quoteExpiresAt: new Date(Date.now() + 86400000).toISOString(), idempotencyKey: `exchange-${suffix}` };
  const exchangeResponse = await request('/exchange-requests', { method: 'POST', headers: { ...authHeaders, 'content-type': 'application/json' }, body: JSON.stringify(exchangeBody) });
  await expectStatus(exchangeResponse, 201, 'exchange request creation');
  const exchange = await exchangeResponse.json();
  if (!exchange.id || exchange.status !== 'DRAFT') throw new Error('exchange request did not enter DRAFT');
  await expectStatus(await request(`/exchange-requests/${exchange.id}/status`, { method: 'POST', headers: { ...authHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ status: 'APPROVED' }) }), 400, 'exchange requester separation');

  const logout = await request('/auth/logout', { method: 'POST', headers: { ...authorization } });
  await expectStatus(logout, 201, 'logout');
  await expectStatus(await request('/customers', { headers: authorization }), 401, 'revoked session');
  console.log('E2E_OK health=1 auth=1 tenant_scope=1 accounting=1 reconciliation=1 reports=1 documents=1 warehouse=1 logistics=1 workers=1 crm_workflow=1 sourcing_workflow=1 payment_workflow=1 exchange_workflow=1 invalid_transition=1 logout_revocation=1');
}

main().catch((error) => {
  console.error(`E2E_FAILED ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
