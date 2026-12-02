import { validate } from 'class-validator';
import { assertCustomerDocumentAttachable, beneficiaryVerificationWhere, canViewBeneficiary, ConversationListQueryDto, customerDocumentAccessWhere, CustomerAssignmentDto, CustomerListQueryDto, customerStatusFilter, exchangeTransitionWhere, ExchangeDto, listWindow, MessageDto, messageDeliveryStatus, NotificationListQueryDto, PaymentRequestListQueryDto, PurchaseOrderListQueryDto, safeSupplierPaymentDetails, shipmentDocumentAccessWhere, ShipmentListQueryDto, shipmentStatusFilter, SupplierListQueryDto, SupplierPaymentDto, supplierPaymentTransitionWhere, supplierStatusFilter, TranslationDto, validateTranslationLanguages } from './operations.module';

describe('payment request queue query validation', () => {
  it('uses an organisation-scoped compare-and-set predicate for payment transitions', () => {
    expect(supplierPaymentTransitionWhere('payment-1', 'org-1', 'SUBMITTED')).toEqual({ id: 'payment-1', organisationId: 'org-1', status: 'SUBMITTED' });
    expect(exchangeTransitionWhere('exchange-1', 'org-1', 'QUOTED')).toEqual({ id: 'exchange-1', organisationId: 'org-1', status: 'QUOTED' });
    expect(beneficiaryVerificationWhere('payment-1', 'org-1')).toEqual({ id: 'payment-1', organisationId: 'org-1', status: 'DRAFT', beneficiaryVerifiedAt: null });
  });

  it('accepts bounded pagination and supported currency shape', async () => {
    const query = Object.assign(new PaymentRequestListQueryDto(), { page: 2, pageSize: 100, status: 'APPROVED', currency: 'TZS' });
    expect(await validate(query)).toHaveLength(0);
  });

  it('rejects malformed currency filters and non-positive pages', async () => {
    const query = Object.assign(new PaymentRequestListQueryDto(), { page: 0, pageSize: 0, currency: 'TANZANIA' });
    const errors = await validate(query);
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['page', 'pageSize', 'currency']));
  });

  it('applies the same boundary validation to purchase-order queues', async () => {
    const query = Object.assign(new PurchaseOrderListQueryDto(), { page: 1, pageSize: 25, currency: 'US' });
    const errors = await validate(query);
    expect(errors.map(error => error.property)).toContain('currency');
  });

  it('validates notification queue pagination', async () => {
    const query = Object.assign(new NotificationListQueryDto(), { page: 0, pageSize: 0 });
    const errors = await validate(query);
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['page', 'pageSize']));
    const invalid = Object.assign(new NotificationListQueryDto(), { status: 'UNKNOWN', channel: 'PIGEON' });
    expect((await validate(invalid)).map(error => error.property)).toEqual(expect.arrayContaining(['status', 'channel']));
  });

  it('validates conversation queue pagination', async () => {
    const query = Object.assign(new ConversationListQueryDto(), { page: 0, pageSize: 0 });
    const errors = await validate(query);
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['page', 'pageSize']));
  });

  it('bounds message bodies and attachment metadata at the API boundary', async () => {
    const dto = Object.assign(new MessageDto(), { body: 'x'.repeat(10_001), attachments: 'x'.repeat(100_001) });
    expect((await validate(dto)).map(error => error.property)).toEqual(expect.arrayContaining(['body', 'attachments']));
  });

  it('normalizes operational list windows to a bounded, deterministic page', () => {
    expect(listWindow(0, 500)).toEqual({ page: 1, pageSize: 100, skip: 0, take: 100 });
    expect(listWindow(3, 25)).toEqual({ page: 3, pageSize: 25, skip: 50, take: 25 });
  });

  it('does not mark a message globally read until every member has read it', () => {
    expect(messageDeliveryStatus(3, 1)).toBe('DELIVERED');
    expect(messageDeliveryStatus(3, 3)).toBe('READ');
    expect(messageDeliveryStatus(0, 0)).toBe('DELIVERED');
  });

  it('requires non-empty idempotency keys when payment requests provide them', async () => {
    const supplierPayment = Object.assign(new SupplierPaymentDto(), { amountMinor: '100', currency: 'TZS', purpose: 'Invoice', beneficiary: '{}', idempotencyKey: '' });
    const exchange = Object.assign(new ExchangeDto(), { fromCurrency: 'TZS', toCurrency: 'CNY', sourceAmountMinor: '100', indicativeRate: '0.01', feeMinor: '0', quoteExpiresAt: '2099-01-01T00:00:00.000Z', idempotencyKey: '' });
    const [paymentErrors, exchangeErrors] = await Promise.all([validate(supplierPayment), validate(exchange)]);
    expect(paymentErrors.map(error => error.property)).toContain('idempotencyKey');
    expect(exchangeErrors.map(error => error.property)).toContain('idempotencyKey');
  });

  it('redacts beneficiary instructions unless the dedicated permission is present', () => {
    const request = { amountMinor: 100n, beneficiary: { accountNumber: 'secret' }, history: [] };
    expect(canViewBeneficiary(['payments.view'])).toBe(false);
    expect(safeSupplierPaymentDetails(request, ['payments.view'])).toMatchObject({ amountMinor: '100', beneficiaryPresent: true, beneficiaryRedacted: true });
    expect(safeSupplierPaymentDetails(request, ['payments.beneficiary.view']).beneficiary).toEqual(request.beneficiary);
  });

  it('restricts translation requests to English, Swahili and Mandarin', async () => {
    const dto = Object.assign(new TranslationDto(), { sourceLanguage: 'en', targetLanguage: 'fr' });
    expect((await validate(dto)).map(error => error.property)).toContain('targetLanguage');
    expect(validateTranslationLanguages(' SW ', 'ZH')).toEqual({ sourceLanguage: 'sw', targetLanguage: 'zh' });
    expect(() => validateTranslationLanguages('fr', 'en')).toThrow();
  });

  it('builds restricted-document predicates for the requesting user', () => {
    expect(customerDocumentAccessWhere('user-1')).toEqual({ OR: [{ restricted: false }, { restricted: true, accessGrants: { some: { userId: 'user-1', permission: { in: ['READ', 'WRITE', 'ADMIN'] } } } }] });
    expect(shipmentDocumentAccessWhere('user-1', true)).toEqual({ OR: [{ restricted: false }, { restricted: true, accessGrants: { some: { userId: 'user-1', permission: { in: ['WRITE', 'ADMIN'] } } } }] });
  });

  it('prevents expired or cross-customer document reassignment', () => {
    expect(() => assertCustomerDocumentAttachable(null, 'customer-1', new Date(Date.now() + 60_000))).not.toThrow();
    expect(() => assertCustomerDocumentAttachable('customer-1', 'customer-2', null)).toThrow('another customer');
    expect(() => assertCustomerDocumentAttachable(null, 'customer-1', new Date(Date.now() - 1_000))).toThrow('retention');
  });

  it('validates bounded supplier search filters', async () => {
    const query = Object.assign(new SupplierListQueryDto(), { page: 0, pageSize: 0, q: 'maize', country: 'TZ', status: 'VERIFIED' });
    expect((await validate(query)).map(error => error.property)).toEqual(expect.arrayContaining(['page', 'pageSize']));
    const invalid = Object.assign(new SupplierListQueryDto(), { status: 'UNKNOWN' });
    expect((await validate(invalid)).map(error => error.property)).toContain('status');
  });

  it('rejects unknown supplier lifecycle filters and normalizes valid ones', () => {
    expect(supplierStatusFilter(' verified ')).toBe('VERIFIED');
    expect(() => supplierStatusFilter('UNKNOWN')).toThrow('Supplier status is invalid');
  });

  it('validates CRM and logistics lifecycle filters against canonical states', async () => {
    expect(customerStatusFilter(' active ')).toBe('ACTIVE');
    expect(shipmentStatusFilter(' in_transit ')).toBe('IN_TRANSIT');
    expect(() => customerStatusFilter('UNKNOWN')).toThrow('Customer status is invalid');
    expect(() => shipmentStatusFilter('UNKNOWN')).toThrow('Shipment status is invalid');
    expect((await validate(Object.assign(new CustomerListQueryDto(), { status: 'UNKNOWN' }))).map(error => error.property)).toContain('status');
    expect((await validate(Object.assign(new ShipmentListQueryDto(), { status: 'UNKNOWN' }))).map(error => error.property)).toContain('status');
  });

  it('allows account-manager unassignment but validates assigned identifiers', async () => {
    expect(await validate(new CustomerAssignmentDto())).toHaveLength(0);
    expect((await validate(Object.assign(new CustomerAssignmentDto(), { accountManagerId: 42 }))).map(error => error.property)).toContain('accountManagerId');
  });

  it('validates bounded customer search filters', async () => {
    const query = Object.assign(new CustomerListQueryDto(), { page: 0, pageSize: 0, q: 'acme', status: 'ACTIVE', segment: 'enterprise', accountManagerId: 'user-1' });
    expect((await validate(query)).map(error => error.property)).toEqual(expect.arrayContaining(['page', 'pageSize']));
  });
});
