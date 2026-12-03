import { BadRequestException, Body, Controller, Get, Headers, Injectable, Module, Param, Post, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { Request } from 'express';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { SecretBoxService } from '../../common/security/secret-box.service';
import { AuditService } from '../../common/audit/audit.service';
import { OutboxService } from '../../common/outbox/outbox.service';
import { BackgroundQueueService } from '../../common/queue/background-queue.service';
import { assertSafeExternalEndpoint, assertSafeResolvedExternalEndpoint } from '../../common/security/network.rules';
import { AuthUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { FinanceModule, FinanceService } from '../finance/finance.module';

const envBase = 'https://api.snippe.sh';
const paymentStatuses = ['pending', 'active', 'completed', 'failed', 'voided', 'expired', 'cancelled'];

export function normalizeTanzanianNumber(value: string) {
  const digits = value.trim().replace(/[\s()+-]/g, '');
  const normalized = digits.startsWith('0') ? `255${digits.slice(1)}` : digits;
  if (!/^255[67]\d{8}$/.test(normalized)) throw new BadRequestException('Enter a valid Tanzanian mobile number in 0XXXXXXXXX or 255XXXXXXXXX format');
  return normalized;
}
export function snippeWebhookSignature(secret: string, timestamp: string, rawBody: Buffer) { return createHmac('sha256', secret).update(`${timestamp}.${rawBody.toString('utf8')}`, 'utf8').digest('hex'); }
export function verifySnippeWebhook(secret: string, timestamp: string, signature: string, rawBody: Buffer, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!/^\d{10}$/.test(timestamp) || Math.abs(nowSeconds - Number(timestamp)) > 300 || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = Buffer.from(snippeWebhookSignature(secret, timestamp, rawBody), 'hex'); const actual = Buffer.from(signature, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
function settingsOf(record: { providerSettings: Prisma.JsonValue | null }): Record<string, any> {
  const value = record.providerSettings;
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {};
}
function integrationView(record: any) { const settings = settingsOf(record); return { id: record.id, integrationType: record.integrationType, baseUrl: record.baseUrl, status: record.status, enabled: settings.enabled === true, profileId: settings.profileId ?? null, lastTestedAt: record.lastTestedAt, lastError: record.lastError, hasApiKey: Boolean(record.credentialsEncrypted), hasWebhookSecret: Boolean(record.webhookSecretEncrypted), webhookUrl: settings.webhookUrl ?? null }; }

export class SnippeConfigureDto {
  @IsOptional() @IsString() @MaxLength(500) apiKey?: string;
  @IsOptional() @IsString() @MaxLength(500) webhookSecret?: string;
  @IsOptional() @IsString() @MaxLength(100) profileId?: string;
  @IsOptional() @IsString() @MaxLength(500) redirectUrl?: string;
  @IsOptional() @IsString() @MaxLength(500) webhookUrl?: string;
  @IsOptional() @IsBoolean() enabled?: boolean;
}
export class SnippeMobileDto {
  @IsString() @MinLength(1) @MaxLength(100) invoiceId!: string;
  @IsString() @MinLength(9) @MaxLength(24) phoneNumber!: string;
  @IsBoolean() authorized!: boolean;
  @IsString() @MinLength(8) @MaxLength(100) idempotencyKey!: string;
}
export class SnippeCheckoutDto {
  @IsString() @MinLength(1) @MaxLength(100) invoiceId!: string;
  @IsBoolean() authorized!: boolean;
}

@Injectable()
export class SnippePaymentsService {
  constructor(private readonly prisma: PrismaService, private readonly secrets: SecretBoxService, private readonly config: ConfigService, private readonly audit: AuditService, private readonly outbox: OutboxService, private readonly queue: BackgroundQueueService, private readonly finance: FinanceService) {}
  private apiBase() { const base = this.config.get<string>('SNIPPE_API_BASE_URL')?.trim() || envBase; if (base !== envBase) throw new BadRequestException('Snippe requests must use https://api.snippe.sh'); return base; }
  private async integration(organisationId: string, requireEnabled = true) {
    const record = await this.prisma.integrationConfig.findFirst({ where: { organisationId, integrationType: 'SNIPPE', ...(requireEnabled ? { status: 'CONNECTED' } : {}) }, orderBy: { updatedAt: 'desc' } });
    if (!record?.credentialsEncrypted || !record.webhookSecretEncrypted) throw new BadRequestException('Snippe API key and webhook signing key must be configured and connectivity tested');
    if (requireEnabled && (record.providerSettings as any)?.enabled !== true) throw new BadRequestException('Snippe collection is disabled');
    return record;
  }
  private async request(integration: any, path: string, init: RequestInit = {}) {
    const base = integration.baseUrl || this.apiBase(); const url = new URL(path, `${base.replace(/\/$/, '')}/`);
    if (url.protocol !== 'https:' || url.hostname !== 'api.snippe.sh') throw new BadRequestException('Snippe provider URL is not the official HTTPS API');
    await assertSafeExternalEndpoint(url.toString()); await assertSafeResolvedExternalEndpoint(url.toString());
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(url, { ...init, redirect: 'manual', signal: controller.signal, headers: { accept: 'application/json', authorization: `Bearer ${this.secrets.decrypt(integration.credentialsEncrypted)}`, ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers } });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.status === 'error') throw new Error(`Snippe ${response.status}: ${String(payload?.message ?? payload?.error_code ?? 'provider request failed').slice(0, 300)}`);
      return payload?.data ?? payload;
    } finally { clearTimeout(timer); }
  }
  async configure(user: AuthUser, dto: SnippeConfigureDto) {
    const organisationId = user.organisationId!;
    const apiKey = dto.apiKey?.trim() || this.config.get<string>('SNIPPE_API_KEY')?.trim() || '';
    const webhookSecret = dto.webhookSecret?.trim() || this.config.get<string>('SNIPPE_WEBHOOK_SECRET')?.trim() || '';
    const root = this.config.get<string>('APP_PUBLIC_URL')?.trim().replace(/\/$/, '') || '';
    const webhookUrl = dto.webhookUrl?.trim() || this.config.get<string>('SNIPPE_WEBHOOK_URL')?.trim() || (root ? `${root}/api/v1/webhooks/snippe` : '');
    const redirectUrl = dto.redirectUrl?.trim() || this.config.get<string>('SNIPPE_REDIRECT_URL')?.trim() || '';
    for (const [label, value] of [['webhookUrl', webhookUrl], ['redirectUrl', redirectUrl]] as const) if (value) { let url: URL; try { url = new URL(value); } catch { throw new BadRequestException(`${label} must be a valid HTTPS URL`); } if (url.protocol !== 'https:') throw new BadRequestException(`${label} must use HTTPS`); }
    const existing = await this.prisma.integrationConfig.findUnique({ where: { organisationId_name: { organisationId, name: 'Snippe collections' } } });
    const providerSettings = { enabled: dto.enabled ?? this.config.get<string>('SNIPPE_ENABLED') === 'true', profileId: dto.profileId?.trim() || this.config.get<string>('SNIPPE_PAYMENT_PROFILE_ID')?.trim() || null, redirectUrl: redirectUrl || null, webhookUrl: webhookUrl || null };
    const saved = await this.prisma.integrationConfig.upsert({ where: { organisationId_name: { organisationId, name: 'Snippe collections' } }, update: { integrationType: 'SNIPPE', baseUrl: this.apiBase(), userId: user.userId, status: apiKey || existing?.credentialsEncrypted ? 'CONFIGURED' : 'AWAITING_ACTIVATION', lastError: null, ...(apiKey ? { credentialsEncrypted: this.secrets.encrypt(apiKey) } : {}), ...(webhookSecret ? { webhookSecretEncrypted: this.secrets.encrypt(webhookSecret) } : {}), providerSettings }, create: { organisationId, name: 'Snippe collections', integrationType: 'SNIPPE', baseUrl: this.apiBase(), userId: user.userId, status: apiKey && webhookSecret ? 'CONFIGURED' : 'AWAITING_ACTIVATION', credentialsEncrypted: apiKey ? this.secrets.encrypt(apiKey) : null, webhookSecretEncrypted: webhookSecret ? this.secrets.encrypt(webhookSecret) : null, providerSettings } });
    const cleanWebhook = webhookUrl?.replace(/\/$/, '') ?? '';
    const finalWebhookUrl = cleanWebhook ? (cleanWebhook.endsWith(`/${saved.id}`) ? cleanWebhook : `${cleanWebhook}/${saved.id}`) : null;
    const ready = await this.prisma.integrationConfig.update({ where: { id: saved.id }, data: { providerSettings: { ...providerSettings, webhookUrl: finalWebhookUrl } } });
    await this.audit.record({ organisationId, actorId: user.userId, action: 'snippe.configuration.updated', resourceType: 'IntegrationConfig', resourceId: saved.id, metadata: { apiKeyStored: Boolean(apiKey || existing?.credentialsEncrypted), webhookSecretStored: Boolean(webhookSecret || existing?.webhookSecretEncrypted), enabled: (ready.providerSettings as any)?.enabled === true } });
    return integrationView(ready);
  }
  async testConnection(user: AuthUser) {
    const integration = await this.integration(user.organisationId!, false);
    if ((integration.providerSettings as any)?.enabled !== true) throw new BadRequestException('Enable Snippe collection before testing live connectivity');
    try { const data = await this.request(integration, '/v1/payments/balance'); const updated = await this.prisma.integrationConfig.update({ where: { id: integration.id }, data: { status: 'CONNECTED', lastTestedAt: new Date(), lastError: null } }); await this.audit.record({ organisationId: user.organisationId!, actorId: user.userId, action: 'snippe.connectivity.verified', resourceType: 'IntegrationConfig', resourceId: integration.id, metadata: { currency: data?.balance?.currency ?? null } }); return { ...integrationView(updated), provider: 'Snippe', connectivity: 'CONNECTED', balance: data?.balance ?? null, available: data?.available ?? null }; }
    catch (error) { const message = error instanceof Error ? error.message : 'Snippe connectivity check failed'; await this.prisma.integrationConfig.update({ where: { id: integration.id }, data: { status: 'FAILED', lastTestedAt: new Date(), lastError: message.slice(0, 500) } }); throw new BadRequestException(`Snippe connectivity check failed: ${message}`); }
  }
  async integrationStatus(organisationId: string) { const record = await this.prisma.integrationConfig.findFirst({ where: { organisationId, integrationType: 'SNIPPE' }, orderBy: { updatedAt: 'desc' } }); return record ? integrationView(record) : { integrationType: 'SNIPPE', status: 'NOT_CONFIGURED', enabled: false, hasApiKey: false, hasWebhookSecret: false }; }
  async availability(organisationId: string) { const status = await this.integrationStatus(organisationId); const enabled = status.status === 'CONNECTED' && status.enabled; const reason = enabled ? null : status.status === 'NOT_CONFIGURED' ? 'Snippe has not been configured for this organisation. A Super Admin must configure and verify the provider.' : status.status === 'FAILED' ? 'Snippe connectivity failed. A Super Admin must review the integration status and retry the connection check.' : status.enabled !== true ? 'Snippe collections are disabled for this organisation.' : 'Snippe is configured but has not passed its connection check.'; return { provider: 'SNIPPE', enabled, status: status.status, currency: 'TZS', methods: ['MPESA', 'AIRTEL_MONEY', 'MIXX_BY_YAS', 'HALOTEL'], checkout: enabled, reason }; }
  private async customerScope(organisationId: string, userId: string, permissions: string[], suppliedCustomerId?: string | null) {
    if (permissions.includes('*') || permissions.includes('accounting.view')) return suppliedCustomerId ?? null;
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (!user?.email) throw new UnauthorizedException('Customer account must have a verified email associated with its customer profile');
    const customer = await this.prisma.customer.findFirst({ where: { organisationId, email: { equals: user.email, mode: 'insensitive' } }, select: { id: true } });
    if (!customer || (suppliedCustomerId && suppliedCustomerId !== customer.id)) throw new UnauthorizedException('Invoice is not owned by the authenticated customer');
    return customer.id;
  }
  async invoices(user: AuthUser) {
    const customerId = await this.customerScope(user.organisationId!, user.userId, user.permissions);
    const invoices = await this.prisma.invoice.findMany({ where: { organisationId: user.organisationId!, status: { in: ['ISSUED', 'PARTIALLY_PAID'] }, ...(customerId ? { customerId } : {}) }, include: { customer: { select: { id: true, name: true, email: true, phone: true } }, tradeOrder: { select: { id: true, reference: true, status: true } }, payments: { select: { amountMinor: true } } }, orderBy: { createdAt: 'desc' }, take: 100 });
    return invoices.map(invoice => { const paid = invoice.payments.reduce((sum, p) => sum + p.amountMinor, 0n); return { id: invoice.id, reference: invoice.reference, orderId: invoice.tradeOrder?.id ?? null, orderReference: invoice.tradeOrder?.reference ?? null, orderStatus: invoice.tradeOrder?.status ?? null, customer: invoice.customer, status: invoice.status, currency: invoice.currency, totalMinor: invoice.totalMinor.toString(), paidMinor: paid.toString(), outstandingMinor: (invoice.totalMinor - paid).toString(), dueAt: invoice.dueAt?.toISOString() ?? null, items: invoice.items }; }).filter(item => BigInt(item.outstandingMinor) > 0n);
  }
  private async invoiceForPayment(organisationId: string, userId: string, permissions: string[], invoiceId: string, customerId?: string | null) {
    const allowedCustomer = await this.customerScope(organisationId, userId, permissions, customerId);
    const record = await this.prisma.invoice.findFirst({ where: { id: invoiceId, organisationId, ...(allowedCustomer ? { customerId: allowedCustomer } : {}) }, include: { customer: true, tradeOrder: { include: { warehouseBooking: true } }, payments: { select: { amountMinor: true } } } });
    if (!record || !record.customer || !record.tradeOrder) throw new BadRequestException('Invoice does not belong to an eligible order for this customer');
    const customer = record.customer;
    const tradeOrder = record.tradeOrder;
    const invoice: any = record;
    if (!['ISSUED', 'PARTIALLY_PAID'].includes(invoice.status)) throw new BadRequestException('Only issued or partially paid invoices can be collected');
    if (invoice.currency !== 'TZS') throw new BadRequestException('Snippe collections support TZS invoices only');
    const paid = (invoice.payments as Array<{ amountMinor: bigint }>).reduce((sum: bigint, row) => sum + row.amountMinor, 0n); const outstanding = BigInt(invoice.totalMinor) - paid;
    if (outstanding <= 0n || invoice.status === 'PAID') throw new BadRequestException('Invoice has no outstanding balance');
    if (outstanding < 500n) throw new BadRequestException('Snippe mobile money collection minimum is 500 TZS');
    if (outstanding > BigInt(Number.MAX_SAFE_INTEGER)) throw new BadRequestException('Invoice amount exceeds Snippe integer precision limits');
    return { invoice: { ...invoice, customer, tradeOrder }, outstanding };
  }
  private async pendingIntent(organisationId: string, invoiceId: string) {
    return this.prisma.paymentIntent.findFirst({ where: { organisationId, invoiceId, integration: { integrationType: 'SNIPPE' }, status: { in: ['INITIATING', 'PENDING', 'PARTIALLY_PAID', 'RECONCILIATION_REQUIRED'] }, OR: [{ expiresAt: { gt: new Date() } }, { status: 'RECONCILIATION_REQUIRED' }] }, orderBy: { createdAt: 'desc' } });
  }
  private async createIntent(organisationId: string, userId: string, invoice: any, outstanding: bigint, method: 'MOBILE_MONEY' | 'CHECKOUT', requestedIdempotency?: string) {
    const integration = await this.integration(organisationId);
    const expiresAt = new Date(Date.now() + (method === 'MOBILE_MONEY' ? 4 * 60 : 60) * 60_000);
    try {
      const result = await this.prisma.$transaction(async tx => {
        await tx.paymentIntent.updateMany({ where: { organisationId, invoiceId: invoice.id, integrationId: integration.id, status: { in: ['INITIATING', 'PENDING', 'PARTIALLY_PAID'] }, expiresAt: { lte: new Date() } }, data: { status: 'EXPIRED' } });
        const active = await tx.paymentIntent.findFirst({ where: { organisationId, invoiceId: invoice.id, integrationId: integration.id, status: { in: ['INITIATING', 'PENDING', 'PARTIALLY_PAID', 'RECONCILIATION_REQUIRED'] }, OR: [{ expiresAt: { gt: new Date() } }, { status: 'RECONCILIATION_REQUIRED' }] } });
        if (active) { if (active.paymentMethod !== method || active.amountMinor !== outstanding) throw new BadRequestException('An active payment attempt already exists for this invoice'); return { intent: active, idempotent: true }; }
        const intent = await tx.paymentIntent.create({ data: { organisationId, orderId: invoice.tradeOrder.id, invoiceId: invoice.id, integrationId: integration.id, paymentReference: `MT${randomUUID().replace(/-/g, '').slice(0, 24).toUpperCase()}`, status: 'INITIATING', amountMinor: outstanding, currency: 'TZS', paymentMethod: method, expiresAt, providerEvidence: { provider: 'SNIPPE', method, clientIdempotencyKey: requestedIdempotency ?? null } } });
        return { intent, idempotent: false };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      return { ...result, integration };
    } catch (error) {
      if ((error as any)?.code === 'P2002') throw new BadRequestException('Another payment request for this invoice is being created; reload invoice payment status');
      throw error;
    }
  }
  async initiateMobile(user: AuthUser, dto: SnippeMobileDto, customerId?: string | null) {
    if (!dto.authorized) throw new BadRequestException('Explicit authorization is required before sending a mobile money push');
    const phone = normalizeTanzanianNumber(dto.phoneNumber); const { invoice, outstanding } = await this.invoiceForPayment(user.organisationId!, user.userId, user.permissions, dto.invoiceId, customerId);
    const parts = invoice.customer.name.trim().split(/\s+/).filter(Boolean);
    if (parts.length < 2 || !invoice.customer.email) return { requiresCustomerDetails: true, missing: [...(parts.length < 2 ? ['first and last name'] : []), ...(!invoice.customer.email ? ['email'] : [])], message: 'Complete the customer profile with the required name and email before requesting payment.' };
    const existing = await this.pendingIntent(user.organisationId!, invoice.id);
    if (existing) { if (existing.paymentMethod === 'MOBILE_MONEY') return { paymentIntentId: existing.id, paymentReference: existing.paymentReference, providerReference: existing.providerReference, status: existing.status, expiresAt: existing.expiresAt.toISOString(), idempotent: true }; throw new BadRequestException('A hosted checkout is already active for this invoice; use it or let it expire before requesting a mobile push'); }
    const { intent, integration } = await this.createIntent(user.organisationId!, user.userId, invoice, outstanding, 'MOBILE_MONEY', dto.idempotencyKey);
    const settings = settingsOf(integration); const webhookUrl = settings.webhookUrl;
    if (!webhookUrl) throw new BadRequestException('Set SNIPPE_WEBHOOK_URL to a public HTTPS webhook URL before enabling collections');
    const idempotencyKey = `mtc-${intent.id.replace(/-/g, '').slice(0, 24)}`;
    const body = { payment_type: 'mobile', details: { amount: Number(outstanding), currency: 'TZS' }, phone_number: phone, customer: { firstname: parts[0], lastname: parts.slice(1).join(' '), email: invoice.customer.email }, webhook_url: webhookUrl, metadata: { order_id: invoice.tradeOrder.reference, invoice_id: invoice.reference, payment_attempt_id: intent.paymentReference } };
    try {
      const data = await this.request(integration, '/v1/payments', { method: 'POST', headers: { 'Idempotency-Key': idempotencyKey }, body: JSON.stringify(body) });
      const reference = typeof data.reference === 'string' ? data.reference : '';
      if (!reference || data.amount?.value !== Number(outstanding) || data.amount?.currency !== 'TZS') throw new Error('Snippe response reference or amount did not match the invoice');
      const expiration = data.expires_at ? new Date(data.expires_at) : new Date(Date.now() + 4 * 60 * 60_000);
      await this.prisma.paymentIntent.update({ where: { id: intent.id }, data: { providerReference: reference, status: this.localStatus(data.status), expiresAt: expiration } });
      await this.audit.record({ organisationId: user.organisationId!, actorId: user.userId, action: 'snippe.mobile_payment.initiated', resourceType: 'PaymentIntent', resourceId: intent.id, metadata: { invoiceId: invoice.id, paymentReference: reference, amountMinor: outstanding.toString(), currency: 'TZS', phoneLast4: phone.slice(-4) } });
      return { paymentIntentId: intent.id, paymentReference: intent.paymentReference, providerReference: reference, method: 'MOBILE_MONEY', amountMinor: outstanding.toString(), currency: 'TZS', status: data.status === 'active' ? 'PROCESSING' : 'AWAITING_CUSTOMER_AUTHORIZATION', expiresAt: expiration.toISOString(), instructions: 'A USSD payment request has been sent to your phone. Authorize it on your phone; never share your PIN.', idempotent: false };
    } catch (error) { const reason = error instanceof Error ? error.message : 'Snippe request failed'; const uncertain = !/^Snippe 4\d\d:/i.test(reason); await this.prisma.paymentIntent.update({ where: { id: intent.id }, data: { status: uncertain ? 'RECONCILIATION_REQUIRED' : 'FAILED', providerEvidence: { provider: 'SNIPPE', method: 'MOBILE_MONEY', outcome: uncertain ? 'UNKNOWN' : 'REJECTED', recordedAt: new Date().toISOString() } } }); if (uncertain) await this.prisma.operationalException.create({ data: { organisationId: user.organisationId!, workflow: 'SNIPPE_PAYMENT_RECONCILIATION', severity: 'HIGH', resourceType: 'PaymentIntent', resourceId: intent.id, reason: `Snippe payment initiation returned an uncertain result; do not retry until provider status is reconciled. ${reason.slice(0, 500)}` } }); throw error; }
  }
  async initiateMobileForWhatsApp(organisationId: string, customerId: string, invoiceId: string, phoneNumber: string, authorizedFromCurrentMessage: boolean, messageId: string) {
    if (!authorizedFromCurrentMessage) throw new BadRequestException('The latest customer message must explicitly authorize this mobile money push');
    const integration = await this.integration(organisationId);
    if (!integration.userId) throw new BadRequestException('Snippe integration has no authorised operator for payment audit');
    return this.initiateMobile({ organisationId, userId: integration.userId, sessionId: 'whatsapp-agent', permissions: ['*'] }, { invoiceId, phoneNumber, authorized: true, idempotencyKey: `wa-${messageId.replace(/-/g, '').slice(0, 24)}` }, customerId);
  }
  async createCheckout(user: AuthUser, dto: SnippeCheckoutDto, customerId?: string | null) {
    if (!dto.authorized) throw new BadRequestException('Explicit authorization is required before creating a payment checkout');
    const { invoice, outstanding } = await this.invoiceForPayment(user.organisationId!, user.userId, user.permissions, dto.invoiceId, customerId);
    const existing = await this.pendingIntent(user.organisationId!, invoice.id);
    if (existing) { if (existing.paymentMethod === 'CHECKOUT' && existing.paymentUrl) return { paymentIntentId: existing.id, paymentReference: existing.paymentReference, checkoutUrl: existing.paymentUrl, shortPaymentUrl: existing.checkoutShortUrl, amountMinor: outstanding.toString(), currency: 'TZS', status: existing.status, expiresAt: existing.expiresAt.toISOString(), idempotent: true }; throw new BadRequestException('An active payment attempt already exists for this invoice'); }
    const { intent, integration } = await this.createIntent(user.organisationId!, user.userId, invoice, outstanding, 'CHECKOUT');
    const settings = settingsOf(integration); const webhookUrl = settings.webhookUrl; if (!webhookUrl) throw new BadRequestException('Set SNIPPE_WEBHOOK_URL to a public HTTPS webhook URL before enabling collections');
    const items = Array.isArray(invoice.items) ? invoice.items : [];
    const expiresIn = Number(this.config.get<string>('SNIPPE_SESSION_EXPIRES_IN') ?? 3600); if (!Number.isInteger(expiresIn) || expiresIn < 60 || expiresIn > 86400) throw new BadRequestException('SNIPPE_SESSION_EXPIRES_IN must be between 60 and 86400 seconds');
    const body: any = { amount: Number(outstanding), currency: 'TZS', allowed_methods: ['mobile_money'], allow_custom_amount: false, customer: { name: invoice.customer.name, ...(invoice.customer.phone ? { phone: invoice.customer.phone } : {}), ...(invoice.customer.email ? { email: invoice.customer.email } : {}) }, ...(settings.profileId ? { profile_id: settings.profileId } : {}), ...(settings.redirectUrl ? { redirect_url: settings.redirectUrl } : {}), webhook_url: webhookUrl, description: `MTC Global invoice ${invoice.reference}${invoice.tradeOrder.reference ? ` · Order ${invoice.tradeOrder.reference}` : ''}`.slice(0, 500), metadata: { order_id: invoice.tradeOrder.reference, invoice_id: invoice.reference, payment_attempt_id: intent.paymentReference }, expires_in: expiresIn, line_items: items.slice(0, 50).flatMap((item: any, index: number) => { const name = String(item.description ?? item.name ?? '').slice(0, 150); const value = Number(item.amountMinor); if (!name || !Number.isSafeInteger(value) || value <= 0) return []; return [{ id: String(item.id ?? `item-${index + 1}`).slice(0, 100), name, quantity: 1, unit_price: value }]; }) };
    try {
      // Snippe's general auth page documents API keys while its sessions page says JWT; we use the configured API key consistently.
      const data = await this.request(integration, '/api/v1/sessions', { method: 'POST', headers: { 'Idempotency-Key': `mtc-${intent.id.replace(/-/g, '').slice(0, 24)}` }, body: JSON.stringify(body) });
      const checkoutUrl = this.checkoutUrl(data.checkout_url); const shortUrl = data.payment_link_url ? this.checkoutUrl(data.payment_link_url) : (data.short_code ? this.checkoutUrl(`https://snippe.me/p/${encodeURIComponent(data.short_code)}`) : null);
      const sessionRef = typeof data.reference === 'string' ? data.reference : '';
      if (!sessionRef || !checkoutUrl || data.amount !== Number(outstanding) || data.currency !== 'TZS') throw new Error('Snippe session response did not match the fixed invoice amount');
      const expiration = data.expires_at ? new Date(data.expires_at) : new Date(Date.now() + 60 * 60_000);
      await this.prisma.paymentIntent.update({ where: { id: intent.id }, data: { providerReference: sessionRef, paymentUrl: checkoutUrl, checkoutShortUrl: shortUrl, status: this.localStatus(data.status), expiresAt: expiration, providerEvidence: { provider: 'SNIPPE', method: 'CHECKOUT', shortCode: data.short_code ?? null } } });
      await this.audit.record({ organisationId: user.organisationId!, actorId: user.userId, action: 'snippe.checkout.created', resourceType: 'PaymentIntent', resourceId: intent.id, metadata: { invoiceId: invoice.id, sessionReference: sessionRef, amountMinor: outstanding.toString(), currency: 'TZS', expiresAt: expiration.toISOString() } });
      return { paymentIntentId: intent.id, paymentReference: intent.paymentReference, sessionReference: sessionRef, method: 'CHECKOUT', checkoutUrl, shortPaymentUrl: shortUrl, amountMinor: outstanding.toString(), currency: 'TZS', status: data.status === 'active' ? 'PROCESSING' : 'AWAITING_PAYMENT', expiresAt: expiration.toISOString(), idempotent: false };
    } catch (error) { const reason = error instanceof Error ? error.message : 'Snippe request failed'; const uncertain = !/^Snippe 4\d\d:/i.test(reason); await this.prisma.paymentIntent.update({ where: { id: intent.id }, data: { status: uncertain ? 'RECONCILIATION_REQUIRED' : 'FAILED', providerEvidence: { provider: 'SNIPPE', method: 'CHECKOUT', outcome: uncertain ? 'UNKNOWN' : 'REJECTED', recordedAt: new Date().toISOString() } } }); if (uncertain) await this.prisma.operationalException.create({ data: { organisationId: user.organisationId!, workflow: 'SNIPPE_SESSION_RECONCILIATION', severity: 'HIGH', resourceType: 'PaymentIntent', resourceId: intent.id, reason: `Snippe checkout session creation returned an uncertain result; reconcile before retry. ${reason.slice(0, 500)}` } }); throw error; }
  }
  async createCheckoutForWhatsApp(organisationId: string, customerId: string, invoiceId: string, explicitlyRequestedForCurrentMessage: boolean) {
    if (!explicitlyRequestedForCurrentMessage) throw new BadRequestException('The latest customer message must explicitly request a hosted checkout link');
    const integration = await this.integration(organisationId);
    if (!integration.userId) throw new BadRequestException('Snippe integration has no authorised operator for payment audit');
    return this.createCheckout({ organisationId, userId: integration.userId, sessionId: 'whatsapp-agent', permissions: ['*'] }, { invoiceId, authorized: true }, customerId);
  }
  async resendPushForWhatsApp(organisationId: string, customerId: string, invoiceId: string, explicitlyRequestedForCurrentMessage: boolean) {
    if (!explicitlyRequestedForCurrentMessage) throw new BadRequestException('The latest customer message must explicitly request a replacement mobile payment push');
    const integration = await this.integration(organisationId);
    const intent = await this.prisma.paymentIntent.findFirst({ where: { organisationId, invoiceId, integrationId: integration.id, order: { customerId }, paymentMethod: 'MOBILE_MONEY', status: 'PENDING', expiresAt: { gt: new Date() }, providerReference: { not: null } }, orderBy: { createdAt: 'desc' } });
    if (!intent?.providerReference) throw new BadRequestException('There is no active mobile money push to resend; create a new request after reconciliation');
    const previous = intent.providerEvidence && typeof intent.providerEvidence === 'object' && !Array.isArray(intent.providerEvidence) ? intent.providerEvidence as Record<string, any> : {};
    const lastPush = previous.lastPushAt ? new Date(previous.lastPushAt).getTime() : 0;
    const attempts = Number(previous.pushResendCount ?? 0);
    if (attempts >= 3 || Date.now() - lastPush < 60_000) throw new BadRequestException('Mobile money push resend limit reached; wait or check the provider status');
    const claimed = await this.prisma.paymentIntent.updateMany({ where: { id: intent.id, status: 'PENDING', updatedAt: intent.updatedAt }, data: { providerEvidence: { ...previous, lastPushAt: new Date().toISOString(), pushResendCount: attempts + 1 } } });
    if (!claimed.count) throw new BadRequestException('Payment attempt changed; refresh its status before requesting another push');
    const data = await this.request(integration, `/v1/payments/${encodeURIComponent(intent.providerReference)}/push`, { method: 'POST' });
    return { paymentIntentId: intent.id, providerReference: intent.providerReference, status: 'AWAITING_CUSTOMER_AUTHORIZATION', providerStatus: data.status ?? 'pending', expiresAt: intent.expiresAt.toISOString(), message: 'The provider has been asked to send another USSD push. Authorize it on your phone; never share your PIN.' };
  }
  private checkoutUrl(raw: unknown) { if (typeof raw !== 'string') return null; const url = new URL(raw); if (url.protocol !== 'https:' || !['snippe.me', 'www.snippe.me'].includes(url.hostname)) throw new BadRequestException('Snippe returned a non-official checkout host'); return url.toString(); }
  private localStatus(raw: unknown) { const status = String(raw ?? '').toLowerCase(); return ({ pending: 'PENDING', active: 'PENDING', completed: 'PAID', failed: 'FAILED', voided: 'CANCELLED', expired: 'EXPIRED', cancelled: 'CANCELLED' } as Record<string, string>)[status] ?? 'PENDING'; }
  async status(user: AuthUser, id: string, customerId?: string | null) {
    const integration = await this.integration(user.organisationId!, false);
    const intent = await this.prisma.paymentIntent.findFirst({ where: { id, organisationId: user.organisationId!, integrationId: integration.id }, include: { invoice: { include: { customer: true, payments: true } }, order: { select: { customerId: true, reference: true, status: true } } } });
    if (!intent) throw new BadRequestException('Payment attempt not found');
    await this.customerScope(user.organisationId!, user.userId, user.permissions, customerId ?? intent.order.customerId);
    if (intent.providerReference && ['INITIATING', 'PENDING', 'RECONCILIATION_REQUIRED'].includes(intent.status)) {
      const endpoint = intent.paymentMethod === 'CHECKOUT' ? `/api/v1/sessions/${encodeURIComponent(intent.providerReference)}` : `/v1/payments/${encodeURIComponent(intent.providerReference)}`;
      const provider = await this.request(integration, endpoint);
      const providerStatus = String(provider.status ?? '').toLowerCase();
      if (providerStatus === 'active') await this.prisma.paymentIntent.updateMany({ where: { id: intent.id, organisationId: intent.organisationId, status: { in: ['INITIATING', 'PENDING'] } }, data: { providerEvidence: { ...(intent.providerEvidence && typeof intent.providerEvidence === 'object' && !Array.isArray(intent.providerEvidence) ? intent.providerEvidence as any : {}), lastProviderStatus: 'active', lastStatusCheckAt: new Date().toISOString() } } });
      if (providerStatus === 'completed') {
        const amountValue = typeof provider.amount === 'object' ? provider.amount.value : provider.amount;
        const currency = typeof provider.amount === 'object' ? provider.amount.currency : provider.currency;
        if (Number(amountValue) !== Number(intent.amountMinor) || String(currency).toUpperCase() !== intent.currency) throw new BadRequestException('Snippe status response amount does not match the invoice; reconciliation exception required');
        const eventId = `reconcile-${intent.id}-${String(provider.reference ?? intent.providerReference).slice(0, 48)}`;
        const event = await this.prisma.snippeWebhookEvent.upsert({ where: { integrationId_eventId: { integrationId: integration.id, eventId } }, update: {}, create: { organisationId: intent.organisationId, integrationId: integration.id, eventId, eventType: 'payment.completed', payload: { eventType: 'payment.completed', reference: provider.reference ?? intent.providerReference, session_reference: provider.session_reference ?? (intent.paymentMethod === 'CHECKOUT' ? intent.providerReference : null), status: provider.status, amount: { value: Number(amountValue), currency }, settlement: provider.settlement ?? null, completed_at: provider.completed_at ?? null, metadata: provider.metadata ?? null } } });
        await this.processWebhook(event.id);
      } else if (['failed', 'expired', 'voided', 'cancelled'].includes(providerStatus)) {
        await this.prisma.paymentIntent.updateMany({ where: { id: intent.id, status: { in: ['INITIATING', 'PENDING', 'RECONCILIATION_REQUIRED'] } }, data: { status: providerStatus === 'expired' ? 'EXPIRED' : providerStatus === 'voided' || providerStatus === 'cancelled' ? 'CANCELLED' : 'FAILED', providerEvidence: { providerStatus, reconciledAt: new Date().toISOString() } } });
      }
    }
    const fresh = await this.prisma.paymentIntent.findFirstOrThrow({ where: { id: intent.id, organisationId: user.organisationId! }, include: { invoice: true, order: true } });
    const evidence = fresh.providerEvidence && typeof fresh.providerEvidence === 'object' && !Array.isArray(fresh.providerEvidence) ? fresh.providerEvidence as any : {};
    const displayStatus = fresh.status === 'PENDING' && fresh.paymentMethod === 'MOBILE_MONEY' ? (evidence.lastProviderStatus === 'active' ? 'PROCESSING' : 'AWAITING_CUSTOMER_AUTHORIZATION') : fresh.status === 'PENDING' ? 'AWAITING_PAYMENT' : fresh.status;
    return { id: fresh.id, invoiceId: fresh.invoiceId, invoiceReference: fresh.invoice.reference, orderId: fresh.orderId, orderReference: fresh.order.reference, paymentReference: fresh.paymentReference, providerReference: fresh.providerReference, method: fresh.paymentMethod, status: displayStatus, amountMinor: fresh.amountMinor.toString(), amountReceivedMinor: fresh.amountReceivedMinor.toString(), currency: fresh.currency, checkoutUrl: fresh.paymentUrl, shortPaymentUrl: fresh.checkoutShortUrl, expiresAt: fresh.expiresAt.toISOString(), confirmedAt: fresh.confirmedAt?.toISOString() ?? null, invoiceStatus: fresh.invoice.status, orderStatus: fresh.order.status };
  }
  async acceptWebhook(integrationId: string, rawBody: Buffer | undefined, timestamp: string | undefined, signature: string | undefined) {
    if (!rawBody || rawBody.length > 256_000 || !timestamp || !signature) throw new BadRequestException('Signed Snippe webhook body and headers are required');
    const integration = await this.prisma.integrationConfig.findFirst({ where: { id: integrationId, integrationType: 'SNIPPE', status: 'CONNECTED', providerSettings: { path: ['enabled'], equals: true } } });
    if (!integration?.webhookSecretEncrypted) throw new UnauthorizedException('Snippe webhook integration is not configured');
    if (!verifySnippeWebhook(this.secrets.decrypt(integration.webhookSecretEncrypted), timestamp, signature, rawBody)) throw new UnauthorizedException('Snippe webhook signature is invalid or expired');
    let incoming: any; try { incoming = JSON.parse(rawBody.toString('utf8')); } catch { throw new BadRequestException('Snippe webhook JSON is invalid'); }
    const eventType = String(incoming.type ?? incoming.event ?? ''); if (!['payment.completed', 'payment.failed', 'payment.voided', 'payment.expired', 'payout.completed', 'payout.failed', 'payout.reversed'].includes(eventType)) return { accepted: true, ignored: true };
    const data = incoming.data ?? incoming; const eventId = typeof incoming.id === 'string' ? incoming.id : createHmac('sha256', this.secrets.decrypt(integration.webhookSecretEncrypted)).update(rawBody).digest('hex');
    const storedPayload = { eventType, reference: data.reference ?? null, session_reference: data.session_reference ?? null, external_reference: data.external_reference ?? null, status: data.status ?? null, amount: data.amount ?? null, settlement: data.settlement ?? null, metadata: data.metadata ?? null, completed_at: data.completed_at ?? null, created_at: data.created_at ?? null, failure_reason: data.failure_reason ?? null };
    try {
      const event = await this.prisma.$transaction(async tx => {
        const saved = await tx.snippeWebhookEvent.create({ data: { organisationId: integration.organisationId, integrationId: integration.id, eventId, eventType, payload: storedPayload } });
        return tx.processingJob.create({ data: { organisationId: integration.organisationId, kind: 'SNIPPE_WEBHOOK', idempotencyKey: `snippe:${integration.id}:${eventId}`, payload: { snippeEventId: saved.id }, status: 'PENDING' } });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      await this.queue.dispatch(event.id, event.kind, integration.organisationId);
      return { accepted: true, queued: true };
    } catch (error) { if ((error as any)?.code === 'P2002') return { accepted: true, idempotent: true }; throw error; }
  }
  async processWebhook(eventId: string) {
    const event = await this.prisma.snippeWebhookEvent.findUnique({ where: { id: eventId } }); if (!event || event.status === 'PROCESSED') return { idempotent: true };
    try {
      const payload = event.payload as any; const status = String(payload.status ?? '').toLowerCase();
      if (!event.eventType.startsWith('payment.')) { await this.prisma.snippeWebhookEvent.update({ where: { id: event.id }, data: { status: 'IGNORED', processedAt: new Date() } }); return { ignored: true }; }
      const reference = String(payload.reference ?? ''); const sessionReference = String(payload.session_reference ?? '');
      const intent = await this.prisma.paymentIntent.findFirst({ where: { integrationId: event.integrationId, OR: [{ providerReference: reference }, ...(sessionReference ? [{ providerReference: sessionReference }] : [])] }, include: { invoice: { include: { payments: true } }, order: true, integration: true } });
      if (!intent) throw new BadRequestException('Snippe payment event does not match a stored payment or checkout session');
      if (['payment.failed', 'payment.voided', 'payment.expired'].includes(event.eventType) || ['failed', 'voided', 'expired'].includes(status)) {
        await this.prisma.$transaction(async tx => { await tx.paymentIntent.updateMany({ where: { id: intent.id, status: { in: ['PENDING', 'INITIATING'] } }, data: { status: event.eventType === 'payment.expired' || status === 'expired' ? 'EXPIRED' : event.eventType === 'payment.voided' || status === 'voided' ? 'CANCELLED' : 'FAILED', providerEvidence: payload } }); await tx.snippeWebhookEvent.update({ where: { id: event.id }, data: { status: 'PROCESSED', processedAt: new Date(), attempts: { increment: 1 } } }); });
        return { applied: true, status };
      }
      if (event.eventType !== 'payment.completed' || status !== 'completed') throw new BadRequestException('Unsupported Snippe payment state');
      const amount = BigInt(payload.amount?.value ?? 0); const currency = String(payload.amount?.currency ?? '').toUpperCase();
      if (amount <= 0n || amount !== intent.amountMinor || currency !== intent.currency) throw new BadRequestException('Snippe amount or currency does not match the fixed invoice collection');
      const integration = intent.integration; if (!integration.userId) throw new BadRequestException('Snippe integration has no authorised accounting actor');
      const providerReference = reference;
      await this.prisma.$transaction(async tx => {
        const duplicate = await tx.trustedTransaction.findFirst({ where: { organisationId: intent.organisationId, source: `SNIPPE:${integration.id}`, externalReference: providerReference } });
        if (duplicate) { await tx.snippeWebhookEvent.update({ where: { id: event.id }, data: { status: 'PROCESSED', processedAt: new Date(), attempts: { increment: 1 } } }); return; }
        const invoice = await tx.invoice.findFirstOrThrow({ where: { id: intent.invoiceId, organisationId: intent.organisationId } });
        const allocationSum = await tx.invoicePaymentAllocation.aggregate({ where: { invoiceId: invoice.id }, _sum: { amountMinor: true } }); const paidBefore = allocationSum._sum.amountMinor ?? 0n; const outstanding = invoice.totalMinor - paidBefore;
        const applied = amount < outstanding ? amount : (outstanding > 0n ? outstanding : 0n); const overpaid = amount - applied;
        if (overpaid > 0n) await tx.operationalException.create({ data: { organisationId: intent.organisationId, workflow: 'SNIPPE_OVERPAYMENT', severity: 'HIGH', resourceType: 'Invoice', resourceId: invoice.id, reason: `Snippe payment ${providerReference} exceeded the invoice's remaining balance by ${overpaid.toString()} ${currency} minor units. The excess is recorded as customer funds pending refund or credit handling.` } });
        const feeValue = BigInt(payload.settlement?.fees?.value ?? 0); const netValue = BigInt(payload.settlement?.net?.value ?? (amount - feeValue));
        if (feeValue < 0n || netValue < 0n || feeValue + netValue !== amount || String(payload.settlement?.fees?.currency ?? currency).toUpperCase() !== currency || String(payload.settlement?.net?.currency ?? currency).toUpperCase() !== currency) throw new BadRequestException('Snippe settlement gross, fee and net values are inconsistent');
        const occurredAt = payload.completed_at ? new Date(payload.completed_at) : new Date(); if (Number.isNaN(occurredAt.getTime())) throw new BadRequestException('Snippe completion timestamp is invalid');
        const transaction = await tx.trustedTransaction.create({ data: { organisationId: intent.organisationId, source: `SNIPPE:${integration.id}`, externalReference: providerReference, amountMinor: amount, currency, occurredAt, recipientName: 'MTC Global', rawMetadata: { provider: 'SNIPPE', sessionReference: sessionReference || null, paymentMethod: payload.channel?.provider ?? 'mobile_money', settlement: payload.settlement ?? null, authenticated: true } } });
        if (amount > 0n) { let allocationId: string | null = null; if (applied > 0n) { const allocation = await tx.invoicePaymentAllocation.create({ data: { organisationId: intent.organisationId, invoiceId: invoice.id, transactionId: transaction.id, createdById: integration.userId!, amountMinor: applied } }); allocationId = allocation.id; } const actor = { organisationId: intent.organisationId, userId: integration.userId!, sessionId: 'snippe-webhook', permissions: ['*'] }; const lines: any[] = []; if (netValue > 0n) lines.push({ code: '1000', debitMinor: netValue, creditMinor: 0n, memo: `Snippe settlement net ${providerReference}` }); if (feeValue > 0n) lines.push({ code: '5000', debitMinor: feeValue, creditMinor: 0n, memo: `Snippe processing fee ${providerReference}` }); if (applied > 0n) lines.push({ code: '1100', debitMinor: 0n, creditMinor: applied, memo: `Invoice collection ${invoice.reference}` }); if (overpaid > 0n) lines.push({ code: '2000', debitMinor: 0n, creditMinor: overpaid, memo: `Customer overpayment liability ${invoice.reference}` }); const journal = await this.finance.postBusinessJournal(tx, actor, `SNIPPE-${transaction.id}`, `Snippe collection ${providerReference}`, currency, lines); if (allocationId) await tx.invoicePaymentAllocation.update({ where: { id: allocationId }, data: { journalEntryId: journal.id } }); }
        const paidAfter = paidBefore + applied; const fullyPaid = paidAfter >= invoice.totalMinor; if (fullyPaid) { await tx.invoice.update({ where: { id: invoice.id }, data: { status: 'PAID' } }); await tx.invoiceHistory.create({ data: { invoiceId: invoice.id, actorId: integration.userId, fromStatus: invoice.status, toStatus: 'PAID', note: 'Paid through authenticated Snippe collection webhook', snapshot: { providerReference, amountMinor: amount.toString(), appliedMinor: applied.toString(), overpaidMinor: overpaid.toString() } } }); }
        await tx.trustedTransaction.update({ where: { id: transaction.id }, data: { status: applied === amount ? 'MATCHED' : 'PARTIALLY_ALLOCATED' } });
        const paymentIntentStatus = paidAfter >= invoice.totalMinor ? 'PAID' : 'PARTIALLY_PAID'; await tx.paymentIntent.update({ where: { id: intent.id }, data: { providerReference, amountReceivedMinor: { increment: amount }, status: paymentIntentStatus, confirmedAt: new Date(), providerEvidence: { ...payload, authenticated: true, settlement: { gross: amount.toString(), fees: feeValue.toString(), net: netValue.toString() } } } });
        const order = await tx.tradeOrder.update({ where: { id: intent.orderId }, data: { status: fullyPaid ? 'CONFIRMED' : 'PARTIALLY_PAID' } });
        await this.audit.record({ organisationId: intent.organisationId, actorId: integration.userId!, action: 'snippe.payment.reconciled', resourceType: 'PaymentIntent', resourceId: intent.id, metadata: { providerReference, invoiceId: invoice.id, amountMinor: amount.toString(), appliedMinor: applied.toString(), overpaidMinor: overpaid.toString(), feeMinor: feeValue.toString(), netMinor: netValue.toString(), fullyPaid } }, tx);
        await this.outbox.enqueue({ organisationId: intent.organisationId, eventType: 'PaymentConfirmed', aggregateType: 'PaymentIntent', aggregateId: intent.id, payload: { orderId: order.id, invoiceId: invoice.id, providerReference, amountMinor: amount.toString(), appliedMinor: applied.toString(), overpaidMinor: overpaid.toString(), currency, fullyPaid } }, tx);
        if (fullyPaid) await this.outbox.enqueue({ organisationId: intent.organisationId, eventType: 'OrderActivated', aggregateType: 'TradeOrder', aggregateId: order.id, payload: { invoiceId: invoice.id, paymentIntentId: intent.id } }, tx);
        await tx.snippeWebhookEvent.update({ where: { id: event.id }, data: { status: 'PROCESSED', processedAt: new Date(), attempts: { increment: 1 } } });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5000, timeout: 15000 });
      return { applied: true, providerReference };
    } catch (error) { await this.prisma.snippeWebhookEvent.update({ where: { id: event.id }, data: { status: 'FAILED', attempts: { increment: 1 }, lastError: (error instanceof Error ? error.message : 'Processing failed').slice(0, 1000) } }); throw error; }
  }
}

@Controller('integrations/snippe') @UseGuards(JwtAuthGuard)
class SnippeIntegrationController {
  constructor(private readonly service: SnippePaymentsService) {}
  @Get('status') @RequirePermissions('platform.integrations.manage') status(@CurrentUser() user: AuthUser) { return this.service.integrationStatus(user.organisationId!); }
  @Post('configure') @RequirePermissions('platform.integrations.manage') configure(@CurrentUser() user: AuthUser, @Body() dto: SnippeConfigureDto) { return this.service.configure(user, dto); }
  @Post('test') @RequirePermissions('platform.integrations.manage') test(@CurrentUser() user: AuthUser) { return this.service.testConnection(user); }
}
@Controller('payments/snippe') @UseGuards(JwtAuthGuard)
class SnippeCustomerPaymentsController {
  constructor(private readonly service: SnippePaymentsService) {}
  @Get('availability') @RequirePermissions('payments.create') availability(@CurrentUser() user: AuthUser) { return this.service.availability(user.organisationId!); }
  @Get('invoices') @RequirePermissions('payments.create') invoices(@CurrentUser() user: AuthUser) { return this.service.invoices(user); }
  @Post('mobile-money') @RequirePermissions('payments.create') mobile(@CurrentUser() user: AuthUser, @Body() dto: SnippeMobileDto) { return this.service.initiateMobile(user, dto); }
  @Post('checkout') @RequirePermissions('payments.create') checkout(@CurrentUser() user: AuthUser, @Body() dto: SnippeCheckoutDto) { return this.service.createCheckout(user, dto); }
  @Get('status/:id') @RequirePermissions('payments.create') status(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.service.status(user, id); }
}
@Controller('webhooks/snippe')
class SnippeWebhookController {
  constructor(private readonly service: SnippePaymentsService) {}
  @Post(':integrationId') receive(@Param('integrationId') id: string, @Req() req: Request & { rawBody?: Buffer }, @Headers('x-webhook-timestamp') timestamp?: string, @Headers('x-webhook-signature') signature?: string) { return this.service.acceptWebhook(id, req.rawBody, timestamp, signature); }
}

@Module({ imports: [JwtModule.register({}), FinanceModule], controllers: [SnippeIntegrationController, SnippeCustomerPaymentsController, SnippeWebhookController], providers: [SnippePaymentsService, JwtAuthGuard], exports: [SnippePaymentsService] })
export class SnippePaymentsModule {}
