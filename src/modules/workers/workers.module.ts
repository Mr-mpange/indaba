import { BadRequestException, Controller, Get, Injectable, Module, OnModuleDestroy, OnModuleInit, Param, Post, UseGuards } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AiClientService } from '../../common/ai/ai-client.service';
import { parseAiCostMinor } from '../../common/ai/usage.rules';
import { AiUsageService } from '../../common/ai/ai-usage.service';
import { PrivateStorageService } from '../../common/storage/private-storage.service';
import { AuditService } from '../../common/audit/audit.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { createHash } from 'crypto';
import { SecretBoxService } from '../../common/security/secret-box.service';
import { assertSafeResolvedExternalEndpoint } from '../../common/security/network.rules';
import { isReceiptProcessable } from '../payments/payment.rules';
import { BackgroundQueueService } from '../../common/queue/background-queue.service';
import { reportCurrency, reportDates } from '../reports/reports.module';
import { WhatsAppAutomationModule } from '../whatsapp-automation/whatsapp-automation.module';
import { WhatsAppAgentService } from '../whatsapp-automation/whatsapp-agent.service';
import { OutboxService } from '../../common/outbox/outbox.service';
import { SnippePaymentsModule, SnippePaymentsService } from '../snippe/snippe-payments.module';

export function providerReference(payload: unknown): string | null { if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null; const value = payload as Record<string, unknown>; for (const key of ['id', 'message_id', 'messageId', 'reference']) { if (typeof value[key] !== 'string') continue; const reference = value[key].trim(); if (reference && reference.length <= 200) return reference; } return null; }
export const notificationDeliveryCandidates = ['PENDING', 'AWAITING_ACTIVATION'] as const;
export function notificationIntegrationTypes(channel: string) { const normalized = channel.trim().toUpperCase(); return [normalized, `${normalized}_PROVIDER`]; }
export function notificationRetryBackoffMs(attempts: number) { return Math.min(60 * 60_000, 2 ** Math.max(0, attempts - 1) * 5_000); }
export function notificationAttemptTerminal(currentAttempts: number, maxAttempts = 5) { return currentAttempts + 1 >= maxAttempts; }
export function workerFailureWhere(job: { id: string; attempts: number }, organisationId: string) { return { id: job.id, organisationId, status: 'RUNNING', attempts: job.attempts + 1 }; }
export function workerCompletionWhere(job: { id: string; attempts: number }, organisationId: string) { return workerFailureWhere(job, organisationId); }
export function workerCancellationWhere(job: { id: string; status: string; attempts: number }, organisationId: string) { return { id: job.id, organisationId, status: job.status, attempts: job.attempts }; }
export function notificationClaimWhere(notification: { id: string; attempts: number }, organisationId: string) { return { id: notification.id, organisationId, status: 'DELIVERING', attempts: notification.attempts + 1 }; }
export function documentIndexClaimWhere(documentId: string, organisationId: string, contentHash: string) { return { id: documentId, organisationId, status: 'PROCESSING' as const, indexContentHash: contentHash }; }
export function documentExtractionClaimWhere(documentId: string, organisationId: string, versionKey: string) { return { id: documentId, organisationId, status: 'PROCESSING' as const, extractionVersionKey: versionKey }; }
export function outboxClaimWhere(event: { id: string; attempts: number }, organisationId: string) { return { id: event.id, organisationId, publishedAt: null, deadLetteredAt: null, attempts: event.attempts, nextAttemptAt: { lte: new Date() } }; }

@Injectable()
export class WorkerService implements OnModuleInit, OnModuleDestroy {
  private reservationSweep?: NodeJS.Timeout;
  private outboxSweep?: NodeJS.Timeout;
  private outboxSweepRunning = false;
  constructor(private readonly prisma: PrismaService, private readonly ai: AiClientService, private readonly storage: PrivateStorageService, private readonly audit: AuditService, private readonly aiUsage?: AiUsageService, private readonly secrets?: SecretBoxService, private readonly queue?: BackgroundQueueService, private readonly whatsappAgent?: WhatsAppAgentService, private readonly outbox?: OutboxService, private readonly snippe?: SnippePaymentsService) {}
  onModuleInit() {
    this.queue?.registerProcessor((jobId, organisationId) => this.processJobs(organisationId, 1, jobId));
    this.reservationSweep = setInterval(() => { void this.whatsappAgent?.expireReservations().catch(() => undefined); }, 60_000); this.reservationSweep.unref();
    const publish = async () => {
      if (this.outboxSweepRunning) return;
      this.outboxSweepRunning = true;
      try {
        const organisations = await this.prisma.organisation.findMany({ select: { id: true }, take: 1000 });
        for (const organisation of organisations) {
          await this.processOutbox(organisation.id, 25);
          await this.dispatchJobs(organisation.id, 50);
        }
      } catch { /* persistent outbox/job rows are retried on the next sweep */ }
      finally { this.outboxSweepRunning = false; }
    };
    this.outboxSweep = setInterval(() => { void publish(); }, 5_000); this.outboxSweep.unref();
    void publish();
  }
  onModuleDestroy() { if (this.reservationSweep) clearInterval(this.reservationSweep); if (this.outboxSweep) clearInterval(this.outboxSweep); }
  private notificationTemplate(eventType: string, aggregateType: string, aggregateId: string) { const templates: Record<string, { title: string; body: string }> = { 'payment_receipt.uploaded': { title: 'Payment receipt uploaded', body: 'A payment receipt is ready for processing and review.' }, 'payment_receipt.reviewed': { title: 'Payment receipt reviewed', body: 'A payment receipt review decision has been recorded.' }, 'procurement.purchase_order.created': { title: 'Purchase order created', body: 'A purchase order has been created and is awaiting workflow action.' }, 'shipment.created': { title: 'Shipment created', body: 'A shipment record has been created for logistics processing.' }, 'supplier_payment.created': { title: 'Supplier payment request created', body: 'A supplier payment request requires its configured workflow.' }, 'exchange.created': { title: 'Exchange request created', body: 'An exchange request has been created and requires approval.' } }; return templates[eventType] ?? { title: `Business event: ${eventType}`, body: `Event ${eventType} was recorded for ${aggregateType} ${aggregateId}.` }; }

  async processOutbox(organisationId: string, limit = 25) {
    const events = await this.prisma.outboxEvent.findMany({ where: { organisationId, publishedAt: null, deadLetteredAt: null, attempts: { lt: 5 }, nextAttemptAt: { lte: new Date() } }, orderBy: { occurredAt: 'asc' }, take: Math.min(100, Math.max(1, limit)) });
    let processed = 0; let failed = 0;
    for (const event of events) {
      const claimed = await this.prisma.outboxEvent.updateMany({ where: outboxClaimWhere(event, organisationId), data: { attempts: { increment: 1 } } });
      if (!claimed.count) continue;
      try {
        await this.prisma.$transaction(async tx => {
          const eventPayload = event.payload as { userId?: string; email?: string; resetToken?: string; expiresAt?: string };
          if (event.eventType === 'PaymentInitiationRequested' && event.organisationId) {
            const payload = event.payload as { orderId?: string };
            if (!payload.orderId) throw new Error('Payment initiation event payload is incomplete');
            await tx.processingJob.upsert({ where: { organisationId_kind_idempotencyKey: { organisationId: event.organisationId, kind: 'PAYMENT_INITIATION', idempotencyKey: `outbox:${event.id}` } }, update: {}, create: { organisationId: event.organisationId, kind: 'PAYMENT_INITIATION', idempotencyKey: `outbox:${event.id}`, payload: { orderId: payload.orderId }, status: 'PENDING' }, select: { id: true, kind: true } });
          } else if (event.eventType === 'OrderActivated' && event.organisationId) {
            const order = await tx.tradeOrder.findFirst({ where: { id: event.aggregateId, organisationId: event.organisationId }, include: { customer: { include: { addresses: { where: { isPrimary: true }, take: 1 } } }, warehouseBooking: { include: { warehouse: true } }, deal: true, shipment: true } });
            if (order?.warehouseBooking && !order.shipment) {
              const address = order.customer.addresses[0];
              if (address) {
                const trackingReference = `MTC-${createHash('sha256').update(`${order.id}:${event.id}`).digest('hex').slice(0, 16).toUpperCase()}`;
                const requirements = order.deal.requirements && typeof order.deal.requirements === 'object' && !Array.isArray(order.deal.requirements) ? order.deal.requirements as Record<string, unknown> : {};
                const shipment = await tx.shipment.create({ data: { organisationId: event.organisationId, tradeOrderId: order.id, reference: `SHIP-${order.reference}`, trackingReference, status: 'AWAITING_WAREHOUSE_RECEIPT', origin: order.warehouseBooking.warehouse.city, destination: `${address.city}, ${address.country}`, cargo: { productCategory: requirements.productCategory ?? 'Customer goods', warehouseBookingId: order.warehouseBooking.id, orderId: order.id } } });
                const milestone = await tx.shipmentEvent.create({ data: { shipmentId: shipment.id, status: 'AWAITING_WAREHOUSE_RECEIPT', location: order.warehouseBooking.warehouse.city, details: { source: 'order_activation', orderId: order.id }, occurredAt: new Date() } });
                await this.outbox?.enqueue({ organisationId: event.organisationId, eventType: 'ShipmentUpdated', aggregateType: 'Shipment', aggregateId: shipment.id, payload: { shipmentId: shipment.id, customerId: order.customerId, status: shipment.status, location: shipment.origin, occurredAt: milestone.occurredAt.toISOString(), eventId: milestone.id } }, tx);
              } else {
                await tx.operationalException.create({ data: { organisationId: event.organisationId, workflow: 'SHIPMENT_CREATION', severity: 'MEDIUM', resourceType: 'TradeOrder', resourceId: order.id, reason: 'Paid warehouse order has no primary customer delivery address; shipment record needs an address before dispatch.' } });
              }
            }
          } else if (event.eventType === 'auth.password_reset_requested') {
            if (!event.organisationId || !eventPayload.userId || !eventPayload.resetToken || !eventPayload.expiresAt) throw new Error('Password reset event payload is incomplete');
            const publicBase = process.env.APP_PUBLIC_URL?.replace(/\/$/, '');
            const status = publicBase ? 'PENDING' : 'AWAITING_ACTIVATION';
            const body = publicBase ? `Reset your MTC Global password using this link: ${publicBase}/reset-password?token=${encodeURIComponent(eventPayload.resetToken)}. This link expires at ${eventPayload.expiresAt}.` : 'Password reset delivery is awaiting platform activation.';
            await tx.notification.create({ data: { organisationId: event.organisationId, userId: eventPayload.userId, sourceEventId: event.id, type: event.eventType, title: 'Reset your MTC Global password', body, channel: 'EMAIL', status, lastError: publicBase ? null : 'APP_PUBLIC_URL is not configured' } });
          } else if (event.organisationId) {
            const memberships = await tx.membership.findMany({ where: { organisationId: event.organisationId, status: 'ACTIVE', user: { status: 'ACTIVE' } }, select: { userId: true } });
            const template = this.notificationTemplate(event.eventType, event.aggregateType, event.aggregateId);
            const title = template.title;
            const body = template.body;
            if (memberships.length) { const rows: Array<{ organisationId: string; userId: string; sourceEventId: string; type: string; title: string; body: string; channel: string; status: string }> = []; for (const member of memberships) { const preferences = await tx.notificationPreference.findMany({ where: { organisationId: event.organisationId!, userId: member.userId, type: event.eventType, enabled: true }, select: { channel: true } }); const channels = preferences.length ? preferences.map(preference => preference.channel) : ['IN_APP']; for (const channel of channels) rows.push({ organisationId: event.organisationId!, userId: member.userId, sourceEventId: event.id, type: event.eventType, title, body, channel, status: 'PENDING' }); } await tx.notification.createMany({ data: rows, skipDuplicates: true }); }
          }
          await tx.outboxEvent.update({ where: { id: event.id }, data: { publishedAt: new Date(), lastError: null } });
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
        if (event.eventType === 'PaymentInitiationRequested' && this.queue) {
          const pendingPayment = await this.prisma.processingJob.findFirst({ where: { organisationId, kind: 'PAYMENT_INITIATION', idempotencyKey: `outbox:${event.id}` }, select: { id: true, kind: true } });
          if (pendingPayment) await this.queue.dispatch(pendingPayment.id, pendingPayment.kind, organisationId);
        }
        processed++;
      } catch (error) {
        failed++;
        const attempt = event.attempts + 1; const deadLettered = attempt >= 5; const backoffMs = Math.min(60 * 60_000, 2 ** Math.max(0, attempt - 1) * 5_000); await this.prisma.outboxEvent.updateMany({ where: { id: event.id, organisationId, publishedAt: null, deadLetteredAt: null, attempts: attempt }, data: { lastError: error instanceof Error ? error.message : 'Outbox processing failed', nextAttemptAt: new Date(Date.now() + backoffMs), ...(deadLettered ? { deadLetteredAt: new Date() } : {}) } });
      }
    }
    return { inspected: events.length, processed, failed };
  }

  async health(organisationId: string) { const [outbox, jobs, notifications, queue] = await Promise.all([this.prisma.outboxEvent.groupBy({ by: ['publishedAt'], where: { organisationId }, _count: { _all: true } }), this.prisma.processingJob.groupBy({ by: ['status'], where: { organisationId }, _count: { _all: true } }), this.prisma.notification.groupBy({ by: ['status'], where: { organisationId }, _count: { _all: true } }), this.queue?.health() ?? Promise.resolve({ configured: false, status: 'AWAITING_ACTIVATION', queue: 'mtc-global-processing' })]); const count = (rows: Array<{ status?: string; publishedAt?: Date | null; _count: { _all: number } }>, status: string) => rows.find(row => row.status === status)?._count._all ?? 0; return { organisationId, pending: outbox.filter(row => row.publishedAt === null).reduce((sum, row) => sum + row._count._all, 0), published: outbox.filter(row => row.publishedAt !== null).reduce((sum, row) => sum + row._count._all, 0), jobs: { pending: count(jobs, 'PENDING'), running: count(jobs, 'RUNNING'), retryWait: count(jobs, 'RETRY_WAIT'), deadLetter: count(jobs, 'DEAD_LETTER'), completed: count(jobs, 'COMPLETED') }, notifications: { pending: count(notifications, 'PENDING'), delivering: count(notifications, 'DELIVERING'), awaitingActivation: count(notifications, 'AWAITING_ACTIVATION'), failed: count(notifications, 'FAILED') }, queue }; }
  async dispatchJobs(organisationId: string, limit = 50) { return this.queue?.dispatchPending(organisationId, limit) ?? { configured: false, inspected: 0, dispatched: 0, awaitingActivation: 0, failed: 0, jobs: [] }; }
  private async deliverExternalNotification(organisationId: string, notification: any): Promise<{ providerRef: string } | { awaitingActivation: true }> {
    const integration = await this.prisma.integrationConfig.findFirst({ where: { organisationId, integrationType: { in: notificationIntegrationTypes(notification.channel) }, status: 'CONNECTED' }, select: { baseUrl: true, credentialsEncrypted: true } });
    if (!integration?.credentialsEncrypted || !this.secrets) return { awaitingActivation: true };
    const recipient = notification.channel === 'EMAIL' ? notification.user?.email : notification.user?.phone;
    if (!recipient) throw new Error(`No recipient address is available for ${notification.channel}`);
    await assertSafeResolvedExternalEndpoint(integration.baseUrl);
    const response = await fetch(integration.baseUrl, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', Authorization: `Bearer ${this.secrets.decrypt(integration.credentialsEncrypted)}` }, body: JSON.stringify({ to: recipient, subject: notification.title, body: notification.body }), signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`${notification.channel} provider returned HTTP ${response.status}`);
    let payload: unknown; try { payload = await response.json(); } catch { throw new Error(`${notification.channel} provider returned a non-JSON response`); }
    const reference = providerReference(payload); if (!reference) throw new Error(`${notification.channel} provider returned no delivery reference`);
    return { providerRef: reference };
  }
  private async finalizeNotification(tx: any, organisationId: string, notification: { id: string; attempts: number; channel: string }, data: Record<string, unknown>, attempt: Record<string, unknown>) { const updated = await tx.notification.updateMany({ where: notificationClaimWhere(notification, organisationId), data }); if (!updated.count) return false; await tx.notificationDeliveryAttempt.create({ data: { notificationId: notification.id, channel: notification.channel, ...attempt } }); return true; }
  async processNotifications(organisationId: string, limit = 50) {
    const now = new Date();
    const staleAt = new Date(now.getTime() - 15 * 60_000);
    await this.prisma.notification.updateMany({ where: { organisationId, status: 'DELIVERING', nextAttemptAt: { lt: staleAt } }, data: { status: 'PENDING', nextAttemptAt: now, lastError: 'Recovered stale notification delivery claim' } });
    const notifications = await this.prisma.notification.findMany({ where: { organisationId, status: { in: [...notificationDeliveryCandidates] }, nextAttemptAt: { lte: now } }, include: { user: { select: { email: true, phone: true } } }, orderBy: { createdAt: 'asc' }, take: Math.min(100, Math.max(1, limit)) });
    let delivered = 0; let awaitingActivation = 0; let failed = 0;
    for (const notification of notifications) {
      const claimed = await this.prisma.notification.updateMany({ where: { id: notification.id, organisationId, status: { in: [...notificationDeliveryCandidates] }, attempts: notification.attempts, nextAttemptAt: { lte: now } }, data: { status: 'DELIVERING', attempts: { increment: 1 }, nextAttemptAt: new Date(now.getTime() + 15 * 60_000) } });
      if (!claimed.count) continue;
      try {
        if (notification.channel === 'IN_APP') {
          await this.prisma.$transaction(async tx => { await this.finalizeNotification(tx, organisationId, notification, { status: 'DELIVERED', deliveredAt: new Date(), nextAttemptAt: new Date(), lastError: null }, { status: 'DELIVERED', providerRef: 'internal' }); });
          delivered++;
        } else {
          const delivery = await this.deliverExternalNotification(organisationId, notification);
          if ('awaitingActivation' in delivery) { await this.prisma.$transaction(async tx => { await this.finalizeNotification(tx, organisationId, notification, { status: 'AWAITING_ACTIVATION', nextAttemptAt: new Date(Date.now() + 5 * 60_000), lastError: `No authorized ${notification.channel} provider is configured` }, { status: 'AWAITING_ACTIVATION', error: `No authorized ${notification.channel} provider is configured` }); }); awaitingActivation++; }
          else { await this.prisma.$transaction(async tx => { await this.finalizeNotification(tx, organisationId, notification, { status: 'DELIVERED', deliveredAt: new Date(), nextAttemptAt: new Date(), lastError: null }, { status: 'DELIVERED', providerRef: delivery.providerRef }); }); delivered++; }
        }
      } catch (error) {
        failed++;
        const message = error instanceof Error ? error.message : 'Notification delivery failed';
        const terminal = notificationAttemptTerminal(notification.attempts);
        const backoffMs = notificationRetryBackoffMs(notification.attempts);
        await this.prisma.$transaction(async tx => { await this.finalizeNotification(tx, organisationId, notification, { status: terminal ? 'FAILED' : 'PENDING', nextAttemptAt: new Date(Date.now() + (terminal ? 0 : backoffMs)), lastError: message }, { status: terminal ? 'FAILED' : 'RETRY_WAIT', error: message }); });
      }
    }
    return { inspected: notifications.length, delivered, awaitingActivation, failed };
  }
  async cancelJob(organisationId: string, jobId: string, actorId: string) {
    return this.prisma.$transaction(async tx => {
      const job = await tx.processingJob.findFirst({ where: { id: jobId, organisationId } });
      if (!job) throw new BadRequestException('Processing job not found');
      if (!['PENDING', 'RETRY_WAIT', 'RUNNING'].includes(job.status)) throw new BadRequestException(`Processing job cannot be cancelled from ${job.status}`);
      const completedAt = new Date();
      const cancelled = await tx.processingJob.updateMany({ where: workerCancellationWhere(job, organisationId), data: { status: 'CANCELLED', lastError: 'Cancelled by an authorised operator', completedAt } });
      if (!cancelled.count) throw new BadRequestException('Processing job changed concurrently; retry cancellation');
      if (job.kind === 'REPORT_EXPORT') { const payload = job.payload as { reportExportId?: string }; if (payload.reportExportId) await tx.reportExport.updateMany({ where: { id: payload.reportExportId, organisationId, status: { in: ['PENDING', 'RETRYING'] } }, data: { status: 'CANCELLED', error: 'Cancelled by an authorised operator' } }); }
      if (job.kind === 'DOCUMENT_INDEX') { const payload = job.payload as { documentId?: string }; if (payload.documentId) await tx.document.updateMany({ where: { id: payload.documentId, organisationId, status: 'PROCESSING' }, data: { status: 'UPLOADED', indexContentHash: null } }); }
      if (job.kind === 'DOCUMENT_EXTRACTION') { const payload = job.payload as { documentId?: string }; if (payload.documentId) await tx.document.updateMany({ where: { id: payload.documentId, organisationId, status: 'PROCESSING' }, data: { status: 'UPLOADED', extractionStatus: 'PENDING', extractionVersionKey: null } }); }
      await this.audit.record({ organisationId, actorId, action: 'worker.job.cancelled', resourceType: 'ProcessingJob', resourceId: job.id, metadata: { kind: job.kind } }, tx);
      return { ...job, status: 'CANCELLED', lastError: 'Cancelled by an authorised operator', completedAt };
    });
  }
  private reportXmlEscape(value: string) { return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;'); }
  private crc32(data: Buffer) { let crc = 0xffffffff; for (const byte of data) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); } return (crc ^ 0xffffffff) >>> 0; }
  private xlsxReport(metrics: Record<string, string | number>) { const rows = Object.entries(metrics).map(([key, value], index) => `<row r="${index + 2}"><c r="A${index + 2}" t="inlineStr"><is><t>${this.reportXmlEscape(key)}</t></is></c><c r="B${index + 2}"><v>${this.reportXmlEscape(String(value))}</v></c></row>`).join(''); const entries: Array<[string, string]> = [['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`], ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`], ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="MTC Global Report" sheetId="1" r:id="rId1"/></sheets></workbook>`], ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`], ['xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>metric</t></is></c><c r="B1" t="inlineStr"><is><t>value</t></is></c></row>${rows}</sheetData></worksheet>`]]; const local: Buffer[] = []; const central: Buffer[] = []; let offset = 0; for (const [name, text] of entries) { const filename = Buffer.from(name); const body = Buffer.from(text); const crc = this.crc32(body); const localHeader = Buffer.alloc(30 + filename.length); localHeader.writeUInt32LE(0x04034b50, 0); localHeader.writeUInt16LE(20, 4); localHeader.writeUInt32LE(crc, 14); localHeader.writeUInt32LE(body.length, 18); localHeader.writeUInt32LE(body.length, 22); localHeader.writeUInt16LE(filename.length, 26); filename.copy(localHeader, 30); local.push(localHeader, body); const centralHeader = Buffer.alloc(46 + filename.length); centralHeader.writeUInt32LE(0x02014b50, 0); centralHeader.writeUInt16LE(20, 4); centralHeader.writeUInt16LE(20, 6); centralHeader.writeUInt32LE(crc, 16); centralHeader.writeUInt32LE(body.length, 20); centralHeader.writeUInt32LE(body.length, 24); centralHeader.writeUInt16LE(filename.length, 28); centralHeader.writeUInt32LE(offset, 42); filename.copy(centralHeader, 46); central.push(centralHeader); offset += localHeader.length + body.length; } const centralBody = Buffer.concat(central); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(centralBody.length, 12); end.writeUInt32LE(offset, 16); return Buffer.concat([...local, centralBody, end]).toString('base64'); }
  private pdfReport(metrics: Record<string, string | number>) { const escape = (value: string) => value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)'); const lines = ['MTC Global Report', ...Object.entries(metrics).map(([key, value]) => `${key}: ${value}`)]; const stream = ['BT', '/F1 12 Tf', '50 750 Td', ...lines.map((line, index) => `${index ? '0 -18 Td' : ''} (${escape(line)}) Tj`), 'ET'].join('\n'); const objects = [`<< /Type /Catalog /Pages 2 0 R >>`, `<< /Type /Pages /Kids [3 0 R] /Count 1 >>`, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>`, `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`, `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`]; let pdf = '%PDF-1.4\n'; const offsets = [0]; objects.forEach((object, index) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${index + 1} 0 obj\n${object}\nendobj\n`; }); const xref = Buffer.byteLength(pdf); pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`; return Buffer.from(pdf).toString('base64'); }
  private async buildReportExport(organisationId: string, filters: { from?: string | null; to?: string | null; currency?: string | null; groupBy?: string | null }, format: 'JSON' | 'CSV' | 'XLSX' | 'PDF') {
    const { from, to } = reportDates({ from: filters.from ?? undefined, to: filters.to ?? undefined });
    const createdAt = from || to ? { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } : undefined;
    const currency = reportCurrency(filters.currency ?? undefined);
    const where = { organisationId, ...(createdAt ? { createdAt } : {}) };
    const monetaryWhere = { ...where, ...(currency ? { currency } : {}) };
    const [customers, suppliers, sourcingRequests, purchaseOrders, purchaseOrderTotals, shipments, receipts, bookings, supplierPaymentTotals, trustedTransactionTotals, invoiceTotals, expenseTotals, aiUsage] = await Promise.all([
      this.prisma.customer.count({ where }),
      this.prisma.supplier.count({ where }),
      this.prisma.sourcingRequest.count({ where }),
      this.prisma.purchaseOrder.count({ where: monetaryWhere }),
      this.prisma.purchaseOrder.aggregate({ where: monetaryWhere, _sum: { totalMinor: true } }),
      this.prisma.shipment.count({ where }),
      this.prisma.paymentReceipt.count({ where }),
      this.prisma.warehouseBooking.count({ where: { organisationId, status: 'APPROVED', ...(createdAt ? { createdAt } : {}) } }),
      this.prisma.supplierPaymentRequest.aggregate({ where: monetaryWhere, _sum: { amountMinor: true } }),
      this.prisma.trustedTransaction.aggregate({ where: monetaryWhere, _sum: { amountMinor: true } }),
      this.prisma.invoice.aggregate({ where: monetaryWhere, _sum: { totalMinor: true } }),
      this.prisma.expense.aggregate({ where: { organisationId, status: 'APPROVED', ...(currency ? { currency } : {}), ...(createdAt ? { incurredAt: createdAt } : {}) }, _sum: { amountMinor: true } }),
      this.prisma.aiUsageRecord.aggregate({ where, _count: { _all: true }, _sum: { estimatedCostMinor: true, providerCostMinor: true, durationMs: true } }),
    ]);
    const grouped = filters.groupBy === 'status' ? await this.prisma.purchaseOrder.groupBy({ by: ['status'], where: monetaryWhere, _count: { _all: true } }) : [];
    const metrics: Record<string, string | number> = { customers, suppliers, sourcingRequests, purchaseOrders, purchaseOrderTotalMinor: (purchaseOrderTotals._sum.totalMinor ?? 0n).toString(), shipments, receipts, approvedWarehouseBookings: bookings, supplierPaymentAmountMinor: (supplierPaymentTotals._sum.amountMinor ?? 0n).toString(), trustedTransactionAmountMinor: (trustedTransactionTotals._sum.amountMinor ?? 0n).toString(), invoiceTotalMinor: (invoiceTotals._sum.totalMinor ?? 0n).toString(), approvedExpenseAmountMinor: (expenseTotals._sum.amountMinor ?? 0n).toString(), aiRequests: aiUsage._count._all, aiEstimatedCostMinor: (aiUsage._sum.estimatedCostMinor ?? 0n).toString(), aiProviderCostMinor: (aiUsage._sum.providerCostMinor ?? 0n).toString(), aiTotalDurationMs: aiUsage._sum.durationMs ?? 0 };
    for (const row of grouped) metrics['purchaseOrderStatus_' + row.status] = row._count._all;
    const report = { generatedAt: new Date().toISOString(), filters, metrics };
    if (format === 'CSV') return ['metric,value', ...Object.entries(metrics).map(([key, value]) => `${key},${value}`)].join('\n');
    if (format === 'XLSX') return this.xlsxReport(metrics);
    if (format === 'PDF') return this.pdfReport(metrics);
    return JSON.stringify(report);
  }

  async processJobs(organisationId: string, limit = 10, targetJobId?: string) {
    const staleAt = new Date(Date.now() - 15 * 60_000);
    await this.prisma.processingJob.updateMany({ where: { organisationId, status: 'RUNNING', startedAt: { lt: staleAt } }, data: { status: 'RETRY_WAIT', availableAt: new Date(), startedAt: null, lastError: 'Recovered stale worker claim' } });
    const jobs = await this.prisma.processingJob.findMany({ where: { organisationId, ...(targetJobId ? { id: targetJobId } : {}), status: { in: ['PENDING', 'RETRY_WAIT'] }, availableAt: { lte: new Date() } }, orderBy: { createdAt: 'asc' }, take: Math.min(50, Math.max(1, limit)) });
    let processed = 0; let failed = 0;
    for (const job of jobs) {
      if (job.attempts >= job.maxAttempts) {
        await this.prisma.processingJob.updateMany({ where: { id: job.id, organisationId, status: { in: ['PENDING', 'RETRY_WAIT'] }, attempts: job.attempts }, data: { status: 'DEAD_LETTER', lastError: job.lastError ?? 'Maximum processing attempts reached' } });
        if (job.kind === 'REPORT_EXPORT') { const payload = job.payload as { reportExportId?: string }; if (payload.reportExportId) await this.prisma.reportExport.updateMany({ where: { id: payload.reportExportId, organisationId, status: { in: ['PENDING', 'RETRYING'] } }, data: { status: 'FAILED', error: job.lastError ?? 'Maximum processing attempts reached' } }); }
        failed++;
        continue;
      }
      const claimed = await this.prisma.processingJob.updateMany({ where: { id: job.id, organisationId, status: { in: ['PENDING', 'RETRY_WAIT'] }, attempts: job.attempts }, data: { status: 'RUNNING', attempts: { increment: 1 }, startedAt: new Date() } });
      if (!claimed.count) continue;
      try {
        if (job.kind === 'WHATSAPP_MESSAGE') {
          if (!this.whatsappAgent) throw new Error('WhatsApp agent worker is unavailable');
          const payload = job.payload as { messageId?: string };
          if (!payload.messageId) throw new Error('WhatsApp message job payload is incomplete');
          await this.whatsappAgent.processInbound(organisationId, payload.messageId);
          await this.prisma.processingJob.updateMany({ where: workerCompletionWhere(job, organisationId), data: { status: 'COMPLETED', completedAt: new Date(), lastError: null } });
        } else if (job.kind === 'PAYMENT_INITIATION') {
          await this.prisma.$transaction(async tx => {
            const payload = job.payload as { orderId?: string };
            if (payload.orderId) await tx.operationalException.create({ data: { organisationId, workflow: 'PAYMENT_METHOD_SELECTION', severity: 'MEDIUM', resourceType: 'TradeOrder', resourceId: payload.orderId, reason: 'Legacy automatic payment initiation was stopped. The customer must choose Pay Now or Pay Later and authorize collection.' } });
            await tx.processingJob.updateMany({ where: workerCompletionWhere(job, organisationId), data: { status: 'DEAD_LETTER', completedAt: new Date(), lastError: 'Customer payment method selection and authorization are required.' } });
          });
        } else if (job.kind === 'SNIPPE_WEBHOOK') {
          if (!this.snippe) throw new Error('Snippe webhook processor is unavailable');
          const payload = job.payload as { snippeEventId?: string };
          if (!payload.snippeEventId) throw new Error('Snippe webhook job payload is incomplete');
          await this.snippe.processWebhook(payload.snippeEventId);
          await this.prisma.processingJob.updateMany({ where: workerCompletionWhere(job, organisationId), data: { status: 'COMPLETED', completedAt: new Date(), lastError: null } });
        } else if (job.kind === 'REPORT_EXPORT') {
          const payload = job.payload as { reportExportId?: string; format?: 'JSON' | 'CSV' | 'XLSX' | 'PDF'; filters?: { from?: string | null; to?: string | null } };
          if (!payload.reportExportId || !payload.format || !payload.filters) throw new Error('Report export job payload is incomplete');
          const content = await this.buildReportExport(organisationId, payload.filters, payload.format);
          await this.prisma.$transaction(async tx => {
            await tx.reportExport.update({ where: { id: payload.reportExportId, organisationId }, data: { status: 'READY', content, error: null, completedAt: new Date() } });
            await tx.processingJob.updateMany({ where: workerCompletionWhere(job, organisationId), data: { status: 'COMPLETED', completedAt: new Date(), lastError: null } });
          });
        } else if (job.kind === 'DOCUMENT_EXTRACTION') {
          const payload = job.payload as { documentId?: string; versionId?: string | null; versionKey?: string };
          if (!payload.documentId) throw new Error('Document extraction job payload is incomplete');
          const document = await this.prisma.document.findFirstOrThrow({ where: { id: payload.documentId, organisationId }, include: { versions: true } });
          const version = payload.versionId ? document.versions.find(item => item.id === payload.versionId) : undefined;
          if (payload.versionId && !version) throw new Error('Document extraction version was not found');
          const versionKey = payload.versionKey ?? `${document.id}:${version?.sha256 ?? document.sha256}`;
          if (document.status !== 'PROCESSING' || document.extractionVersionKey !== versionKey) {
            const superseded = await this.prisma.processingJob.updateMany({ where: workerCompletionWhere(job, organisationId), data: { status: 'COMPLETED', completedAt: new Date(), lastError: 'Superseded by a newer document extraction request' } });
            if (!superseded.count) throw new Error('Document extraction job claim changed concurrently');
            processed++;
            continue;
          }
          const objectKey = version?.objectKey ?? document.objectKey; const contentType = version?.mimeType ?? document.mimeType;
          const startedAt = Date.now(); let extraction: Awaited<ReturnType<AiClientService['extractDocument']>>;
          try { if (this.aiUsage) await this.aiUsage.assertAllowed(organisationId, 'document_extraction'); const bytes = await this.storage.read(objectKey); extraction = await this.ai.extractDocument({ documentId: document.id, objectKey, contentType, bytes }, { organisationId, feature: 'document_extraction' }); }
          catch (error) { try { await this.prisma.aiUsageRecord.create({ data: { organisationId, userId: job.requestedById, feature: 'document_extraction', provider: 'ai-service', model: 'unknown', status: 'FAILED', durationMs: Date.now() - startedAt, error: error instanceof Error ? error.message : 'Document extraction failed' } }); } catch { /* telemetry must not hide the processing failure */ } throw error; }
          await this.prisma.aiUsageRecord.create({ data: { organisationId, userId: job.requestedById, feature: 'document_extraction', provider: extraction.provider ?? 'ai-service', model: extraction.model ?? 'unknown', status: extraction.processing_status === 'extracted' ? 'SUCCEEDED' : 'MANUAL_REVIEW', inputTokens: extraction.usage?.prompt_tokens, outputTokens: extraction.usage?.completion_tokens, estimatedCostMinor: parseAiCostMinor(extraction.usage?.estimated_cost_minor), providerCostMinor: parseAiCostMinor(extraction.usage?.provider_cost_minor), durationMs: Date.now() - startedAt } });
          const extracted = JSON.parse(JSON.stringify({ text: extraction.text, fields: extraction.fields, warnings: extraction.warnings, provider: extraction.provider ?? null, model: extraction.model ?? null })) as Prisma.InputJsonValue;
          await this.prisma.$transaction(async tx => {
            const claimedDocument = await tx.document.updateMany({ where: documentExtractionClaimWhere(document.id, organisationId, versionKey), data: { extractionVersionKey: versionKey } });
            if (!claimedDocument.count) { const superseded = await tx.processingJob.updateMany({ where: workerCompletionWhere(job, organisationId), data: { status: 'COMPLETED', completedAt: new Date(), lastError: 'Superseded by a newer document extraction request' } }); if (!superseded.count) throw new Error('Document extraction job claim changed concurrently'); return; }
            await tx.document.update({ where: { id: document.id }, data: { extractionStatus: extraction.processing_status.toUpperCase(), extracted, extractionVersionKey: null, status: 'READY' } });
            await tx.processingJob.updateMany({ where: workerCompletionWhere(job, organisationId), data: { status: 'COMPLETED', completedAt: new Date(), lastError: null } });
            await this.audit.record({ organisationId, actorId: job.requestedById ?? undefined, action: 'document.extracted', resourceType: 'Document', resourceId: document.id, metadata: { jobId: job.id, processingStatus: extraction.processing_status, versionId: payload.versionId ?? null } }, tx);
          });
        } else if (job.kind === 'DOCUMENT_INDEX') {
          const payload = job.payload as { documentId?: string; text?: string; contentHash?: string; documentSha256?: string };
          if (!payload.documentId || !payload.text || !payload.contentHash) throw new Error('Document index job payload is incomplete');
          const contentHash = payload.contentHash;
          const document = await this.prisma.document.findFirstOrThrow({ where: { id: payload.documentId, organisationId } });
          if (document.status !== 'PROCESSING' || document.indexContentHash !== contentHash) {
            const superseded = await this.prisma.processingJob.updateMany({ where: workerCompletionWhere(job, organisationId), data: { status: 'COMPLETED', completedAt: new Date(), lastError: 'Superseded by a newer document index request' } });
            if (!superseded.count) throw new Error('Document index job claim changed concurrently');
            processed++;
            continue;
          }
          const chunks = payload.text.match(/[\s\S]{1,1200}/g) ?? [];
          let embeddingResult: Awaited<ReturnType<AiClientService['embed']>> = { embeddings: [], processing_status: 'provider_unavailable' };
          const embeddingStartedAt = Date.now();
          let embeddingAllowed = true;
          if (this.aiUsage) { try { await this.aiUsage.assertAllowed(organisationId, 'document_embedding'); } catch { embeddingAllowed = false; } }
          try {
            if (!embeddingAllowed) throw new Error('Document embedding entitlement is unavailable');
            embeddingResult = await this.ai.embed(chunks, { organisationId, feature: 'document_embedding' });
            try { await this.prisma.aiUsageRecord.create({ data: { organisationId, userId: job.requestedById, feature: 'document_embedding', provider: embeddingResult.provider ?? 'unknown', model: embeddingResult.model ?? 'unknown', status: embeddingResult.processing_status, inputTokens: embeddingResult.usage?.prompt_tokens, outputTokens: embeddingResult.usage?.completion_tokens, estimatedCostMinor: parseAiCostMinor(embeddingResult.usage?.estimated_cost_minor), providerCostMinor: parseAiCostMinor(embeddingResult.usage?.provider_cost_minor), durationMs: Date.now() - embeddingStartedAt } }); } catch { /* usage telemetry must not corrupt document indexing */ }
          } catch (error) {
            if (embeddingAllowed) try { await this.prisma.aiUsageRecord.create({ data: { organisationId, userId: job.requestedById, feature: 'document_embedding', provider: 'ai-service', model: 'unknown', status: 'FAILED', durationMs: Date.now() - embeddingStartedAt, error: error instanceof Error ? error.message : 'Embedding provider unavailable' } }); } catch { /* usage telemetry must not corrupt lexical indexing */ }
            /* lexical indexing remains available when the embedding provider is unavailable */
          }
          await this.prisma.$transaction(async tx => {
            const claimedDocument = await tx.document.updateMany({ where: documentIndexClaimWhere(document.id, organisationId, contentHash), data: { indexContentHash: contentHash } });
            if (!claimedDocument.count) { const superseded = await tx.processingJob.updateMany({ where: workerCompletionWhere(job, organisationId), data: { status: 'COMPLETED', completedAt: new Date(), lastError: 'Superseded by a newer document index request' } }); if (!superseded.count) throw new Error('Document index job claim changed concurrently'); return; }
            await tx.documentChunk.deleteMany({ where: { documentId: document.id } });
            await tx.documentChunk.createMany({ data: chunks.map((content, chunkIndex) => ({ documentId: document.id, chunkIndex, content, contentHash: createHash('sha256').update(content).digest('hex'), metadata: { sourceName: document.originalName, untrusted: true }, embedding: embeddingResult.embeddings[chunkIndex] ?? undefined, embeddingModel: embeddingResult.model, embeddingStatus: embeddingResult.embeddings[chunkIndex] ? 'READY' : 'UNAVAILABLE' })) });
            await tx.document.update({ where: { id: document.id }, data: { status: 'READY', indexContentHash: null } });
            await tx.processingJob.updateMany({ where: workerCompletionWhere(job, organisationId), data: { status: 'COMPLETED', completedAt: new Date(), lastError: null } });
            await this.audit.record({ organisationId, actorId: job.requestedById ?? undefined, action: 'document.indexed', resourceType: 'Document', resourceId: document.id, metadata: { jobId: job.id, chunkCount: chunks.length, embeddingStatus: embeddingResult.processing_status } }, tx);
          });
        } else {
          if (job.kind !== 'RECEIPT_EXTRACTION') throw new Error(`No worker handler for ${job.kind}`);
          const payload = job.payload as { receiptId?: string; documentId?: string };
          if (!payload.receiptId || !payload.documentId) throw new Error('Receipt job payload is incomplete');
          const receipt = await this.prisma.paymentReceipt.findFirstOrThrow({ where: { id: payload.receiptId, organisationId }, include: { document: true } });
          if (!isReceiptProcessable(receipt.status, receipt.reviewState)) {
            await this.prisma.processingJob.updateMany({ where: workerCompletionWhere(job, organisationId), data: { status: 'COMPLETED', completedAt: new Date(), lastError: null } });
            processed++;
            continue;
          }
          if (this.aiUsage) await this.aiUsage.assertAllowed(organisationId, 'payment_receipts');
          const aiStartedAt = Date.now();
          let bytes: Buffer;
          let aiAttempted = false;
          let extraction: Awaited<ReturnType<AiClientService['extractReceipt']>>;
          try {
            bytes = await this.storage.read(receipt.document.objectKey);
            aiAttempted = true;
            extraction = await this.ai.extractReceipt({ documentId: receipt.documentId, objectKey: receipt.document.objectKey, contentType: receipt.document.mimeType, bytes }, { organisationId, feature: 'receipt_extraction' });
          } catch (error) {
            if (aiAttempted) await this.prisma.aiUsageRecord.create({ data: { organisationId, userId: job.requestedById, feature: 'receipt_extraction', provider: 'ai-service', model: 'unknown', status: 'FAILED', durationMs: Date.now() - aiStartedAt, error: error instanceof Error ? error.message : 'AI extraction failed' } });
            throw error;
          }
            await this.prisma.aiUsageRecord.create({ data: { organisationId, userId: job.requestedById, feature: 'receipt_extraction', provider: extraction.provider ?? 'ai-service', model: extraction.model ?? 'unknown', status: extraction.processing_status === 'extracted' ? 'SUCCEEDED' : 'MANUAL_REVIEW', inputTokens: extraction.usage?.prompt_tokens, outputTokens: extraction.usage?.completion_tokens, estimatedCostMinor: parseAiCostMinor(extraction.usage?.estimated_cost_minor), providerCostMinor: parseAiCostMinor(extraction.usage?.provider_cost_minor), durationMs: Date.now() - aiStartedAt } });
          const nextState = extraction.processing_status === 'extracted' ? 'AWAITING_TRANSACTION_RECORDS' : 'AWAITING_MANUAL_REVIEW';
          await this.prisma.$transaction(async tx => {
            await tx.paymentReceipt.update({ where: { id: receipt.id }, data: { reviewState: nextState as any, extracted: extraction.fields, perceptualHash: extraction.perceptual_hash, riskIndicators: { warnings: extraction.warnings, manipulationSignals: extraction.manipulation_signals } } });
            await tx.document.update({ where: { id: receipt.documentId }, data: { status: 'READY' } });
            await tx.paymentVerificationHistory.create({ data: { receiptId: receipt.id, actorId: job.requestedById, toStatus: receipt.status, toReviewState: nextState as any, evidence: { extractionStatus: extraction.processing_status, sha256: extraction.sha256 } } });
            await this.audit.record({ organisationId, actorId: job.requestedById ?? undefined, action: 'payment_receipt.worker_processed', resourceType: 'PaymentReceipt', resourceId: receipt.id, metadata: { jobId: job.id, processingStatus: extraction.processing_status } }, tx);
            await tx.processingJob.updateMany({ where: workerCompletionWhere(job, organisationId), data: { status: 'COMPLETED', completedAt: new Date(), lastError: null } });
          });
        }
        processed++;
      } catch (error) {
        failed++;
        const attempt = job.attempts + 1; const dead = attempt >= job.maxAttempts; const message = error instanceof Error ? error.message : 'Processing job failed';
        const failedClaim = await this.prisma.processingJob.updateMany({ where: workerFailureWhere(job, organisationId), data: { status: dead ? 'DEAD_LETTER' : 'RETRY_WAIT', availableAt: new Date(Date.now() + Math.min(60 * 60_000, 2 ** Math.max(0, attempt - 1) * 5_000)), lastError: message } });
        if (!failedClaim.count) continue;
        if (dead && ['DOCUMENT_INDEX', 'DOCUMENT_EXTRACTION'].includes(job.kind)) { const payload = job.payload as { documentId?: string }; if (payload.documentId) await this.prisma.document.updateMany({ where: { id: payload.documentId, organisationId }, data: { status: 'FAILED', ...(job.kind === 'DOCUMENT_EXTRACTION' ? { extractionStatus: 'FAILED' } : {}) } }); }
        if (job.kind === 'REPORT_EXPORT') { const payload = job.payload as { reportExportId?: string }; if (payload.reportExportId) await this.prisma.reportExport.updateMany({ where: { id: payload.reportExportId, organisationId }, data: { status: dead ? 'FAILED' : 'RETRYING', error: message } }); }
      }
    }
    return { inspected: jobs.length, processed, failed };
  }
}

@Controller('workers') @UseGuards(JwtAuthGuard)
class WorkerController { constructor(private readonly service: WorkerService) {} @Get('health') @RequirePermissions('platform.workers.view') health(@CurrentUser() user: AuthUser) { return this.service.health(user.organisationId!); } @Post('outbox/run') @RequirePermissions('platform.workers.run') run(@CurrentUser() user: AuthUser) { return this.service.processOutbox(user.organisationId!); } @Post('jobs/run') @RequirePermissions('platform.workers.run') jobs(@CurrentUser() user: AuthUser) { return this.service.processJobs(user.organisationId!); } @Post('jobs/dispatch') @RequirePermissions('platform.workers.run') dispatch(@CurrentUser() user: AuthUser) { return this.service.dispatchJobs(user.organisationId!); } @Post('jobs/:id/cancel') @RequirePermissions('platform.workers.run') cancel(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.service.cancelJob(user.organisationId!, id, user.userId); } @Post('notifications/run') @RequirePermissions('platform.workers.run') notifications(@CurrentUser() user: AuthUser) { return this.service.processNotifications(user.organisationId!); } }
@Module({ imports: [JwtModule.register({}), WhatsAppAutomationModule, SnippePaymentsModule], controllers: [WorkerController], providers: [WorkerService, JwtAuthGuard] })
export class WorkersModule {}
