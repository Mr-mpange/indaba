import { BadRequestException, Body, Controller, Get, Injectable, Module, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { IsDateString, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuthUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { AuditService } from '../../common/audit/audit.service';

export class ReportRangeDto { @IsOptional() @IsDateString() from?: string; @IsOptional() @IsDateString() to?: string; @IsOptional() @Matches(/^[A-Za-z]{3}$/) currency?: string; @IsOptional() @IsIn(['status']) groupBy?: 'status'; }
export class ReportExportDto extends ReportRangeDto { @IsIn(['JSON', 'CSV', 'XLSX', 'PDF']) format!: 'JSON' | 'CSV' | 'XLSX' | 'PDF'; @IsOptional() @IsString() @MinLength(1) @MaxLength(100) idempotencyKey?: string; }
export function reportDates(dto: ReportRangeDto) { const from = dto.from ? new Date(dto.from) : undefined; const to = dto.to ? new Date(dto.to) : undefined; if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime())) || (from && to && from > to)) throw new BadRequestException('Invalid report date range'); return { from, to }; }
export function reportCurrency(raw?: string) { if (!raw) return undefined; const currency = raw.trim().toUpperCase(); if (!['TZS', 'CNY', 'USD'].includes(currency)) throw new BadRequestException('Report currency must be TZS, CNY or USD'); return currency; }
export function isUniqueConflict(error: unknown) { return (error as { code?: string })?.code === 'P2002'; }
export function reportExportRequestMatches(payload: unknown, format: ReportExportDto['format'], filters: Record<string, unknown>) { if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false; const value = payload as Record<string, unknown>; return value.format === format && JSON.stringify(value.filters ?? null) === JSON.stringify(filters); }
function range(dto: ReportRangeDto) { const { from, to } = reportDates(dto); return { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) }; }

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}
  async analytics(user: AuthUser, dto: ReportRangeDto) {
    reportDates(dto); const currency = reportCurrency(dto.currency);
    const createdAt = range(dto); const postedAt = range(dto); const where = { organisationId: user.organisationId!, ...(dto.from || dto.to ? { createdAt } : {}) };
    const [customers, customerActivities, suppliers, supplierPerformance, supplierDisputes, sourcingRequests, quotations, purchaseOrders, purchaseOrderTotals, shipments, shipmentExceptions, warehouses, bookings, receipts, supplierPayments, trustedTransactions, aiUsage, journalLines, revenueLines, expenseLines, invoices, expenses, invoiceSettlements] = await Promise.all([
      this.prisma.customer.count({ where }),
      this.prisma.customerActivity.count({ where: { customer: { organisationId: user.organisationId! }, ...(dto.from || dto.to ? { createdAt } : {}) } }),
      this.prisma.supplier.count({ where }),
      this.prisma.supplierPerformanceEvent.count({ where: { supplier: { organisationId: user.organisationId! }, ...(dto.from || dto.to ? { occurredAt: createdAt } : {}) } }),
      this.prisma.supplierDispute.count({ where: { supplier: { organisationId: user.organisationId! }, ...(dto.from || dto.to ? { openedAt: createdAt } : {}) } }),
      this.prisma.sourcingRequest.count({ where }),
      this.prisma.quotation.count({ where: { sourcingRequest: { organisationId: user.organisationId! }, ...(dto.from || dto.to ? { createdAt } : {}) } }),
      this.prisma.purchaseOrder.count({ where }),
      this.prisma.purchaseOrder.aggregate({ where: { ...where, ...(currency ? { currency } : {}) }, _sum: { totalMinor: true } }),
      this.prisma.shipment.count({ where }),
      this.prisma.shipmentException.count({ where: { shipment: { organisationId: user.organisationId! }, ...(dto.from || dto.to ? { createdAt } : {}) } }),
      this.prisma.warehouse.count({ where }),
      this.prisma.warehouseBooking.aggregate({ where: { organisationId: user.organisationId!, status: 'APPROVED', ...(dto.from || dto.to ? { createdAt } : {}) }, _count: { _all: true }, _sum: { requestedSqm: true } }),
      this.prisma.paymentReceipt.count({ where }),
      this.prisma.supplierPaymentRequest.aggregate({ where: { ...where, ...(currency ? { currency } : {}) }, _count: { _all: true }, _sum: { amountMinor: true } }),
      this.prisma.trustedTransaction.aggregate({ where: { ...where, ...(currency ? { currency } : {}) }, _count: { _all: true }, _sum: { amountMinor: true } }),
      this.prisma.aiUsageRecord.aggregate({ where, _count: { _all: true }, _sum: { estimatedCostMinor: true, providerCostMinor: true, durationMs: true } }),
      this.prisma.journalLine.aggregate({ where: { journalEntry: { organisationId: user.organisationId!, status: 'POSTED', ...(currency ? { currency } : {}), ...(dto.from || dto.to ? { postedAt } : {}) } }, _sum: { debitMinor: true, creditMinor: true } }),
      this.prisma.journalLine.aggregate({ where: { account: { organisationId: user.organisationId!, type: 'REVENUE', ...(currency ? { currency } : {}) }, journalEntry: { organisationId: user.organisationId!, status: 'POSTED', ...(currency ? { currency } : {}), ...(dto.from || dto.to ? { postedAt } : {}) } }, _sum: { debitMinor: true, creditMinor: true } }),
      this.prisma.journalLine.aggregate({ where: { account: { organisationId: user.organisationId!, type: 'EXPENSE', ...(currency ? { currency } : {}) }, journalEntry: { organisationId: user.organisationId!, status: 'POSTED', ...(currency ? { currency } : {}), ...(dto.from || dto.to ? { postedAt } : {}) } }, _sum: { debitMinor: true, creditMinor: true } }),
      this.prisma.invoice.aggregate({ where: { organisationId: user.organisationId!, status: { in: ['ISSUED', 'OVERDUE', 'PAID'] }, ...(currency ? { currency } : {}), ...(dto.from || dto.to ? { createdAt } : {}) }, _sum: { totalMinor: true } }),
      this.prisma.expense.aggregate({ where: { organisationId: user.organisationId!, status: 'APPROVED', ...(currency ? { currency } : {}), ...(dto.from || dto.to ? { incurredAt: createdAt } : {}) }, _sum: { amountMinor: true } }),
      this.prisma.invoicePaymentAllocation.aggregate({ where: { organisationId: user.organisationId!, ...(currency ? { invoice: { currency } } : {}), ...(dto.from || dto.to ? { createdAt } : {}) }, _sum: { amountMinor: true } }),
    ]);
    const purchaseOrderStatus = dto.groupBy === 'status' ? await this.prisma.purchaseOrder.groupBy({ by: ['status'], where, _count: { _all: true } }) : [];
    const revenueMinor = (revenueLines._sum.creditMinor ?? 0n) - (revenueLines._sum.debitMinor ?? 0n);
    const expenseMinor = (expenseLines._sum.debitMinor ?? 0n) - (expenseLines._sum.creditMinor ?? 0n);
    return { generatedAt: new Date().toISOString(), range: { from: dto.from ?? null, to: dto.to ?? null, currency: currency ?? null }, grouping: dto.groupBy ? { field: dto.groupBy, purchaseOrders: purchaseOrderStatus.map(row => ({ status: row.status, count: row._count._all })) } : null, customerActivity: { customers, activities: customerActivities }, suppliers: { suppliers, performanceEvents: supplierPerformance, disputes: supplierDisputes }, sourcing: { sourcingRequests, quotations }, procurement: { purchaseOrders, purchaseOrderTotalMinor: purchaseOrderTotals._sum.totalMinor?.toString() ?? '0' }, logistics: { shipments, openExceptions: shipmentExceptions }, warehouse: { warehouses, approvedBookings: bookings._count._all, reservedSqm: bookings._sum.requestedSqm?.toString() ?? '0' }, payments: { receipts, supplierPaymentRequests: supplierPayments._count._all, supplierPaymentAmountMinor: supplierPayments._sum.amountMinor?.toString() ?? '0' }, reconciliation: { trustedTransactions: trustedTransactions._count._all, trustedTransactionAmountMinor: trustedTransactions._sum.amountMinor?.toString() ?? '0' }, accounting: { postedDebitsMinor: journalLines._sum.debitMinor?.toString() ?? '0', postedCreditsMinor: journalLines._sum.creditMinor?.toString() ?? '0', invoicedRevenueMinor: invoices._sum.totalMinor?.toString() ?? '0', customerFundsInvoiceSettlementsMinor: invoiceSettlements._sum.amountMinor?.toString() ?? '0', grossTransactionVolumeMinor: trustedTransactions._sum.amountMinor?.toString() ?? '0', approvedExpenseRecordsMinor: expenses._sum.amountMinor?.toString() ?? '0', revenueMinor: revenueMinor.toString(), platformRevenueMinor: revenueMinor.toString(), expenseMinor: expenseMinor.toString() }, aiUsage: { requests: aiUsage._count._all, estimatedCostMinor: aiUsage._sum.estimatedCostMinor?.toString() ?? '0', providerCostMinor: aiUsage._sum.providerCostMinor?.toString() ?? '0', totalDurationMs: aiUsage._sum.durationMs ?? 0 } };
  }
  async requestExport(user: AuthUser, dto: ReportExportDto) {
    reportDates(dto); const currency = reportCurrency(dto.currency); const reportExportId = randomUUID(); const idempotencyKey = dto.idempotencyKey?.trim() || reportExportId; const filters = { from: dto.from ?? null, to: dto.to ?? null, currency: currency ?? null, groupBy: dto.groupBy ?? null };
    const existing = await this.prisma.processingJob.findUnique({ where: { organisationId_kind_idempotencyKey: { organisationId: user.organisationId!, kind: 'REPORT_EXPORT', idempotencyKey } }, include: { reportExport: true } });
    if (existing?.reportExport) { if (!reportExportRequestMatches(existing.payload, dto.format, filters)) throw new BadRequestException('Report export idempotency key was already used with different format or filters'); return { id: existing.reportExport.id, status: existing.reportExport.status, jobId: existing.id, idempotent: true }; }
    try {
      return await this.prisma.$transaction(async tx => {
        const job = await tx.processingJob.create({ data: { organisationId: user.organisationId!, requestedById: user.userId, kind: 'REPORT_EXPORT', idempotencyKey, payload: { reportExportId, format: dto.format, filters } } });
        const report = await tx.reportExport.create({ data: { id: reportExportId, organisationId: user.organisationId!, requestedById: user.userId, processingJobId: job.id, format: dto.format, filters } });
        await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'report.export_queued', resourceType: 'ReportExport', resourceId: report.id, metadata: { jobId: job.id, format: dto.format, filters } }, tx);
        return { id: report.id, status: report.status, jobId: job.id, idempotent: false };
      });
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
      const raced = await this.prisma.processingJob.findUnique({ where: { organisationId_kind_idempotencyKey: { organisationId: user.organisationId!, kind: 'REPORT_EXPORT', idempotencyKey } }, include: { reportExport: true } });
      if (!raced?.reportExport) throw error;
      if (!reportExportRequestMatches(raced.payload, dto.format, filters)) throw new BadRequestException('Report export idempotency key was already used with different format or filters');
      return { id: raced.reportExport.id, status: raced.reportExport.status, jobId: raced.id, idempotent: true };
    }
  }
  exportStatus(user: AuthUser, id: string) { return this.prisma.reportExport.findFirstOrThrow({ where: { id, organisationId: user.organisationId! }, select: { id: true, format: true, filters: true, status: true, content: true, error: true, createdAt: true, completedAt: true } }); }
}

@Controller('reports') @UseGuards(JwtAuthGuard)
class ReportsAnalyticsController { constructor(private readonly service: ReportsService) {} @Get('analytics') @RequirePermissions('reports.view') analytics(@CurrentUser() user: AuthUser, @Query() dto: ReportRangeDto) { return this.service.analytics(user, dto); } @Post('exports') @RequirePermissions('reports.export') export(@CurrentUser() user: AuthUser, @Body() dto: ReportExportDto) { return this.service.requestExport(user, dto); } @Get('exports/:id') @RequirePermissions('reports.export') exportStatus(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.service.exportStatus(user, id); } }
@Module({ imports: [JwtModule.register({})], controllers: [ReportsAnalyticsController], providers: [ReportsService, JwtAuthGuard] })
export class ReportsModule {}
