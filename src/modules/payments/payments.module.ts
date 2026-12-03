import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Module, Param, Post, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsDateString, IsEnum, IsIn, IsInt, IsOptional, IsString, Min, MinLength } from 'class-validator';
import { JwtModule } from '@nestjs/jwt';
import { Type } from 'class-transformer';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { OutboxService } from '../../common/outbox/outbox.service';
import { AiClientService } from '../../common/ai/ai-client.service';
import { PrivateStorageService } from '../../common/storage/private-storage.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { Prisma, ReceiptReviewState, ReceiptStatus } from '@prisma/client';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { assertReceiptProcessable, assertReceiptReviewable, extractReceiptAmount, receiptProcessingBackoffMs, receiptProcessingFailureStatus, trustedApprovalAmount } from './payment.rules';
import { hasApprovalPermission, requiredApprovalPermission } from '../../common/approval/policy.rules';
import { EntitlementService } from '../../common/subscriptions/entitlement.service';
import { parseAiCostMinor } from '../../common/ai/usage.rules';

function paymentLedgerCode(base: string, currency: string) { return currency === 'TZS' ? base : `${base}-${currency}`; }
export function receiptDocumentAccessWhere(userId: string) { return { OR: [{ restricted: false }, { restricted: true, accessGrants: { some: { userId, permission: { in: ['READ', 'WRITE', 'ADMIN'] } } } }] }; }
export function receiptDateRange(from?: string, to?: string) { const start = from ? new Date(from) : undefined; const end = to ? new Date(to) : undefined; if ((start && Number.isNaN(start.getTime())) || (end && Number.isNaN(end.getTime())) || (start && end && start > end)) throw new BadRequestException('Invalid receipt date range'); return { ...(start ? { gte: start } : {}), ...(end ? { lte: end } : {}) }; }
export function receiptProcessingClaimWhere(job: { id: string; attempts: number }, organisationId: string) { return { id: job.id, organisationId, status: { in: ['PENDING', 'RETRY_WAIT'] }, attempts: job.attempts }; }
export function receiptProcessingRunningWhere(job: { id: string; attempts: number }, organisationId: string) { return { id: job.id, organisationId, status: 'RUNNING', attempts: job.attempts + 1 }; }
export function shouldRetryPaymentConflict(error: unknown, attempt: number) { const code = (error as { code?: string })?.code; return ['P2034', 'P2002'].includes(code ?? '') && attempt < 2; }

export class ReviewReceiptDto { @IsIn(['approve', 'reject']) decision!: 'approve' | 'reject'; @IsString() @MinLength(2) note!: string; }
export class ReceiptListQueryDto { @IsOptional() @IsEnum(ReceiptStatus) status?: ReceiptStatus; @IsOptional() @IsEnum(ReceiptReviewState) reviewState?: ReceiptReviewState; @IsOptional() @IsString() q?: string; @IsOptional() @IsDateString() from?: string; @IsOptional() @IsDateString() to?: string; @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1; @IsOptional() @Type(() => Number) @IsInt() @Min(1) pageSize = 25; }

@Injectable()
export class PaymentsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly outbox: OutboxService, private readonly ai: AiClientService, private readonly storage: PrivateStorageService, private readonly entitlements: EntitlementService) {}
  private async serializable<T>(operation: () => Promise<T>): Promise<T> { for (let attempt = 0; attempt < 3; attempt++) { try { return await operation(); } catch (error) { if (!shouldRetryPaymentConflict(error, attempt)) throw error; await new Promise(resolve => setTimeout(resolve, 10 * (attempt + 1))); } } throw new Error('Serializable operation exhausted retries'); }
  private async postVerifiedReceiptJournal(tx: any, user: AuthUser, receiptId: string, amountMinor: bigint, currency: string) {
    const reference = `PAYMENT-${receiptId}`;
    const existing = await tx.journalEntry.findUnique({ where: { organisationId_reference: { organisationId: user.organisationId!, reference } }, include: { lines: true } });
    if (existing) {
      const lines = Array.isArray(existing.lines) ? existing.lines : [];
      const debit = lines.reduce((sum: bigint, line: any) => sum + line.debitMinor, 0n);
      const credit = lines.reduce((sum: bigint, line: any) => sum + line.creditMinor, 0n);
      if (existing.currency !== currency || debit !== amountMinor || credit !== amountMinor) throw new ConflictException('Payment accounting reference already exists with conflicting journal evidence');
      return existing;
    }
    const period = await tx.accountingPeriod.findFirst({ where: { organisationId: user.organisationId!, status: 'OPEN', startsAt: { lte: new Date() }, endsAt: { gte: new Date() } } });
    if (!period) throw new BadRequestException('No open accounting period covers this payment verification');
    const cashCode = paymentLedgerCode('1000', currency); const receivableCode = paymentLedgerCode('1100', currency);
    const accounts = await tx.account.findMany({ where: { organisationId: user.organisationId!, currency, active: true, code: { in: [cashCode, receivableCode] } } });
    const byCode = new Map<string, any>(accounts.map((account: any) => [account.code, account]));
    if (accounts.length !== 2) throw new BadRequestException('Cash and accounts-receivable accounts are not configured for this currency');
    const entry = await tx.journalEntry.create({ data: { organisationId: user.organisationId!, periodId: period.id, createdById: user.userId, reference, description: `Verified customer payment ${receiptId}`, currency, lines: { create: [{ accountId: byCode.get(cashCode).id, debitMinor: amountMinor, creditMinor: 0n, memo: 'Trusted customer payment received' }, { accountId: byCode.get(receivableCode).id, debitMinor: 0n, creditMinor: amountMinor, memo: 'Customer receivable settlement' }] } }, include: { lines: true } });
    await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'accounting.customer_payment.posted', resourceType: 'JournalEntry', resourceId: entry.id, metadata: { receiptId, amountMinor: amountMinor.toString(), currency, reference } }, tx);
    return entry;
  }
  async list(user: AuthUser, query: ReceiptListQueryDto) { const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 25)); const page = Math.max(1, query.page ?? 1); const createdAt = receiptDateRange(query.from, query.to); const search = query.q?.trim(); const where = { organisationId: user.organisationId!, document: { AND: [receiptDocumentAccessWhere(user.userId), ...(search ? [{ originalName: { contains: search, mode: 'insensitive' as const } }] : [])] }, ...(query.status ? { status: query.status } : {}), ...(query.reviewState ? { reviewState: query.reviewState } : {}), ...(query.from || query.to ? { createdAt } : {}) }; const [receipts, total] = await Promise.all([this.prisma.paymentReceipt.findMany({ where, include: { document: { select: { id: true, originalName: true, mimeType: true, byteSize: true, sha256: true, status: true } }, history: { orderBy: { createdAt: 'desc' }, take: 5 } }, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }), this.prisma.paymentReceipt.count({ where })]); return { page, pageSize, total, receipts }; }
  async detail(user: AuthUser, id: string) { const receipt = await this.prisma.paymentReceipt.findFirstOrThrow({ where: { id, organisationId: user.organisationId!, document: receiptDocumentAccessWhere(user.userId) }, include: { document: { select: { id: true, originalName: true, mimeType: true, byteSize: true, sha256: true, status: true, classification: true } }, history: { orderBy: { createdAt: 'asc' } }, allocations: { include: { transaction: { select: { id: true, source: true, externalReference: true, amountMinor: true, currency: true, status: true, occurredAt: true } } }, orderBy: { createdAt: 'asc' } } } }); const processingJobs = await this.prisma.processingJob.findMany({ where: { organisationId: user.organisationId!, kind: 'RECEIPT_EXTRACTION', idempotencyKey: id }, orderBy: { createdAt: 'desc' }, select: { id: true, status: true, attempts: true, maxAttempts: true, availableAt: true, startedAt: true, completedAt: true, lastError: true } }); return { receipt, processingJobs }; }
  async upload(user: AuthUser, file: any) {
    await this.entitlements.assertAllowed(user.organisationId!, 'payment_receipts');
    if (!file?.buffer) throw new BadRequestException('Receipt file is required');
    const stored = await this.storage.put(file, user.organisationId);
    try {
      const uploaded = await this.prisma.$transaction(async (tx) => {
      const duplicate = await tx.document.findFirst({ where: { organisationId: user.organisationId!, sha256: stored.sha256 } });
      if (duplicate) throw new BadRequestException('Duplicate document submission');
      const document = await tx.document.create({ data: { organisationId: user.organisationId!, objectKey: stored.objectKey, originalName: stored.originalName, mimeType: stored.mimeType, byteSize: stored.byteSize, sha256: stored.sha256, status: 'PROCESSING' } });
      const receipt = await tx.paymentReceipt.create({ data: { organisationId: user.organisationId!, documentId: document.id, submittedById: user.userId, fileSha256: stored.sha256, reviewState: ReceiptReviewState.PROCESSING } });
      await tx.processingJob.create({ data: { organisationId: user.organisationId!, requestedById: user.userId, kind: 'RECEIPT_EXTRACTION', idempotencyKey: receipt.id, payload: { receiptId: receipt.id, documentId: document.id } } });
      await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'payment_receipt.uploaded', resourceType: 'PaymentReceipt', resourceId: receipt.id, metadata: { documentId: document.id, sha256: stored.sha256 } }, tx);
      await this.outbox.enqueue({ organisationId: user.organisationId, eventType: 'payment_receipt.process', aggregateType: 'PaymentReceipt', aggregateId: receipt.id, payload: { receiptId: receipt.id, documentId: document.id } }, tx);
        return { receipt, document };
      });
      // Receipt extraction is part of the upload workflow. Run it immediately so
      // installations without a separately scheduled queue dispatcher still
      // produce visible results. This extracts evidence only; it never verifies
      // that funds were received.
      try {
        const receipt = await this.process(user, uploaded.receipt.id);
        return { ...uploaded, receipt };
      } catch (error) {
        return { ...uploaded, processingError: error instanceof Error ? error.message : 'Receipt extraction could not be completed' };
      }
    } catch (error) {
      await this.storage.remove(stored.objectKey);
      throw error;
    }
  }
  async process(user: AuthUser, id: string) {
    await this.entitlements.assertAllowed(user.organisationId!, 'payment_receipts');
    const receipt = await this.prisma.paymentReceipt.findFirstOrThrow({ where: { id, organisationId: user.organisationId!, document: receiptDocumentAccessWhere(user.userId) }, include: { document: true } });
    try { assertReceiptProcessable(receipt.status, receipt.reviewState); } catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'Receipt cannot be processed'); }
    const job = await this.prisma.processingJob.findFirst({ where: { organisationId: user.organisationId!, kind: 'RECEIPT_EXTRACTION', idempotencyKey: id } });
    if (job?.status === 'COMPLETED') return receipt;
    if (job && !['PENDING', 'RETRY_WAIT'].includes(job.status)) throw new BadRequestException('Receipt processing job is already claimed or terminal');
    if (job) { const claimed = await this.prisma.processingJob.updateMany({ where: receiptProcessingClaimWhere(job, user.organisationId!), data: { status: 'RUNNING', attempts: { increment: 1 }, startedAt: new Date(), lastError: null } }); if (!claimed.count) throw new BadRequestException('Receipt processing job could not be claimed'); }
    let extraction: Awaited<ReturnType<AiClientService['extractReceipt']>>;
    const startedAt = Date.now();
    let aiAttempted = false;
    try {
      const bytes = await this.storage.read(receipt.document.objectKey);
      aiAttempted = true;
      extraction = await this.ai.extractReceipt({ documentId: receipt.documentId, objectKey: receipt.document.objectKey, contentType: receipt.document.mimeType, bytes }, { organisationId: user.organisationId!, feature: 'receipt_extraction' });
    } catch (error) {
      if (aiAttempted) await this.prisma.aiUsageRecord.create({ data: { organisationId: user.organisationId!, userId: user.userId, feature: 'receipt_extraction', provider: 'ai-service', model: 'unknown', status: 'FAILED', durationMs: Date.now() - startedAt, error: error instanceof Error ? error.message : 'AI extraction failed' } });
      if (job) await this.prisma.processingJob.updateMany({ where: receiptProcessingRunningWhere(job, user.organisationId!), data: { status: receiptProcessingFailureStatus(job.attempts, job.maxAttempts), availableAt: new Date(Date.now() + receiptProcessingBackoffMs(job.attempts)), lastError: error instanceof Error ? error.message : 'AI extraction failed' } });
      throw error;
    }
    await this.prisma.aiUsageRecord.create({ data: { organisationId: user.organisationId!, userId: user.userId, feature: 'receipt_extraction', provider: extraction.provider ?? 'ai-service', model: extraction.model ?? 'unknown', status: extraction.processing_status === 'extracted' ? 'SUCCEEDED' : 'MANUAL_REVIEW', inputTokens: extraction.usage?.prompt_tokens, outputTokens: extraction.usage?.completion_tokens, estimatedCostMinor: parseAiCostMinor(extraction.usage?.estimated_cost_minor), providerCostMinor: parseAiCostMinor(extraction.usage?.provider_cost_minor), durationMs: Date.now() - startedAt } });
    try {
      return await this.prisma.$transaction(async (tx) => {
        const nextState = extraction.processing_status === 'extracted' ? ReceiptReviewState.AWAITING_TRANSACTION_RECORDS : ReceiptReviewState.AWAITING_MANUAL_REVIEW;
        const updated = await tx.paymentReceipt.update({ where: { id }, data: { reviewState: nextState, extracted: extraction.fields, perceptualHash: extraction.perceptual_hash, riskIndicators: { warnings: extraction.warnings, manipulationSignals: extraction.manipulation_signals } } });
        await tx.document.update({ where: { id: receipt.documentId }, data: { status: 'READY' } });
        await tx.paymentVerificationHistory.create({ data: { receiptId: id, actorId: user.userId, toStatus: updated.status, toReviewState: nextState, evidence: { extractionStatus: extraction.processing_status, sha256: extraction.sha256 } } });
        await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'payment_receipt.processed', resourceType: 'PaymentReceipt', resourceId: id, metadata: { processingStatus: extraction.processing_status } }, tx);
        if (job) { const completed = await tx.processingJob.updateMany({ where: receiptProcessingRunningWhere(job, user.organisationId!), data: { status: 'COMPLETED', completedAt: new Date() } }); if (!completed.count) throw new BadRequestException('Receipt processing job changed concurrently; retry processing'); }
        return updated;
      });
    } catch (error) {
      if (job) await this.prisma.processingJob.updateMany({ where: receiptProcessingRunningWhere(job, user.organisationId!), data: { status: receiptProcessingFailureStatus(job.attempts, job.maxAttempts), availableAt: new Date(Date.now() + receiptProcessingBackoffMs(job.attempts)), lastError: error instanceof Error ? error.message : 'Receipt persistence failed' } });
      throw error;
    }
  }
  async review(user: AuthUser, id: string, dto: ReviewReceiptDto) {
    return this.serializable(() => this.prisma.$transaction(async (tx) => {
      const receipt = await tx.paymentReceipt.findFirstOrThrow({ where: { id, organisationId: user.organisationId!, document: receiptDocumentAccessWhere(user.userId) } });
      if (receipt.submittedById === user.userId) throw new ForbiddenException('Separation of duties: the submitter cannot review the same receipt');
      try { assertReceiptReviewable(receipt.status, receipt.reviewState); } catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'Receipt is not reviewable'); }
      const extractedAmount = extractReceiptAmount(receipt.extracted);
      const allocations = await tx.receiptAllocation.findMany({ where: { receiptId: id }, include: { transaction: { select: { amountMinor: true, currency: true } } } });
      let verifiedAmount: { amountMinor: bigint; currency: string } | null = null;
      if (dto.decision === 'approve') {
        try { verifiedAmount = trustedApprovalAmount({ receiptAmount: extractedAmount, allocations }); }
        catch (error) { throw new BadRequestException(error instanceof Error ? error.message : 'Trusted payment evidence is incomplete'); }
      }
      if (dto.decision === 'approve' && verifiedAmount) {
        const policies = await tx.approvalPolicy.findMany({ where: { organisationId: user.organisationId!, workflow: 'RECEIPT_VERIFICATION', currency: verifiedAmount.currency, active: true } });
        const permission = requiredApprovalPermission(policies, verifiedAmount.currency, verifiedAmount.amountMinor);
        if (!hasApprovalPermission(user.permissions, permission)) throw new ForbiddenException(`Receipt verification requires permission ${permission} for this amount`);
        await this.postVerifiedReceiptJournal(tx, user, id, verifiedAmount.amountMinor, verifiedAmount.currency);
      }
      const reference = dto.decision === 'approve' ? `MTC-PV-${id.replaceAll('-', '').toUpperCase()}` : null;
      const updated = await tx.paymentReceipt.update({ where: { id }, data: { status: dto.decision === 'approve' ? 'VERIFIED' : 'REJECTED', reviewState: dto.decision === 'approve' ? 'APPROVED' : 'REJECTED', reviewerId: user.userId, reviewedAt: new Date(), reviewNote: dto.note, verificationReference: reference, verificationIssuedAt: reference ? new Date() : null } });
      await tx.paymentVerificationHistory.create({ data: { receiptId: id, actorId: user.userId, fromStatus: receipt.status, toStatus: updated.status, fromReviewState: receipt.reviewState, toReviewState: updated.reviewState, evidence: { note: dto.note, trustedAllocationCount: allocations.length, allocatedMinor: allocations.reduce((sum, allocation) => sum + allocation.amountMinor, 0n).toString() } } });
      await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: `payment_receipt.${dto.decision}d`, resourceType: 'PaymentReceipt', resourceId: id, metadata: { note: dto.note, verificationReference: reference } }, tx);
      await this.outbox.enqueue({ organisationId: user.organisationId, eventType: 'payment_receipt.reviewed', aggregateType: 'PaymentReceipt', aggregateId: id, payload: { status: updated.status, verificationReference: reference } }, tx);
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5000, timeout: 10000 }));
  }
}

@Controller('payment-receipts') @UseGuards(JwtAuthGuard)
class PaymentsController {
  constructor(private readonly service: PaymentsService) {}
  @Get() @RequirePermissions('payments.view') list(@CurrentUser() user: AuthUser, @Query() query: ReceiptListQueryDto) { return this.service.list(user, query); }
  @Get(':id') @RequirePermissions('payments.view') detail(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.service.detail(user, id); }
  @Post('upload') @RequirePermissions('payments.submit') @UseInterceptors(FileInterceptor('file')) upload(@CurrentUser() user: AuthUser, @UploadedFile() file: any) { return this.service.upload(user, file); }
  @Post(':id/process') @RequirePermissions('payments.process') process(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.service.process(user, id); }
  @Post(':id/review') @RequirePermissions('payments.review') review(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ReviewReceiptDto) { return this.service.review(user, id, dto); }
}
@Module({ imports: [JwtModule.register({})], controllers: [PaymentsController], providers: [PaymentsService, JwtAuthGuard] }) export class PaymentsModule {}
