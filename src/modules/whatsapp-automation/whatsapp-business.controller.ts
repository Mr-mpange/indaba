import { BadRequestException, Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { IsString, MaxLength } from 'class-validator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';

function pageValue(value: unknown, fallback: number, max: number) {
  const parsed = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw new BadRequestException('Pagination values must be positive integers');
  return Math.min(parsed, max);
}
function jsonSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? item.toString() : item));
}
export class ExceptionResolutionDto { @IsString() @MaxLength(2000) resolution!: string; }

@Controller('whatsapp')
@UseGuards(JwtAuthGuard)
export class WhatsAppBusinessController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get('deals')
  @RequirePermissions('crm.view')
  async deals(@CurrentUser() user: AuthUser, @Query() query: Record<string, string>) {
    const organisationId = user.organisationId!; const page = pageValue(query.page, 1, 1000000); const pageSize = pageValue(query.pageSize, 25, 100);
    const where = { organisationId, ...(query.status ? { status: query.status.slice(0, 50) } : {}) };
    const [items, total] = await Promise.all([this.prisma.whatsAppDeal.findMany({ where, include: { customer: { select: { id: true, name: true, phone: true } }, tradeOrder: { include: { invoice: true, warehouseBooking: { include: { warehouse: true } } } } }, orderBy: { updatedAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }), this.prisma.whatsAppDeal.count({ where })]);
    return jsonSafe({ items, page, pageSize, total });
  }

  @Get('orders')
  @RequirePermissions('accounting.view')
  async orders(@CurrentUser() user: AuthUser, @Query() query: Record<string, string>) {
    const organisationId = user.organisationId!; const page = pageValue(query.page, 1, 1000000); const pageSize = pageValue(query.pageSize, 25, 100);
    const where = { organisationId, ...(query.status ? { status: query.status.slice(0, 50) } : {}) };
    const [items, total] = await Promise.all([this.prisma.tradeOrder.findMany({ where, include: { customer: { select: { id: true, name: true, phone: true } }, deal: { select: { id: true, status: true, summary: true, requirements: true, offers: true } }, invoice: true, warehouseBooking: { include: { warehouse: true } }, shipment: true }, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }), this.prisma.tradeOrder.count({ where })]);
    return jsonSafe({ items, page, pageSize, total });
  }

  @Get('exceptions')
  @RequirePermissions('platform.integrations.manage')
  async exceptions(@CurrentUser() user: AuthUser, @Query() query: Record<string, string>) {
    const organisationId = user.organisationId!; const page = pageValue(query.page, 1, 1000000); const pageSize = pageValue(query.pageSize, 25, 100);
    const where = { organisationId, ...(query.status ? { status: query.status.slice(0, 30) } : {}) };
    const [items, total] = await Promise.all([this.prisma.operationalException.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }), this.prisma.operationalException.count({ where })]);
    return { items, page, pageSize, total };
  }

  @Post('exceptions/:id/resolve')
  @RequirePermissions('platform.integrations.manage')
  async resolveException(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ExceptionResolutionDto) {
    const organisationId = user.organisationId!;
    return this.prisma.$transaction(async tx => {
      const found = await tx.operationalException.findFirst({ where: { id, organisationId, status: 'OPEN' } });
      if (!found) throw new BadRequestException('Open operational exception not found in this organisation');
      const updated = await tx.operationalException.update({ where: { id: found.id }, data: { status: 'RESOLVED', resolution: dto.resolution.trim(), assignedToId: user.userId, resolvedAt: new Date() } });
      await this.audit.record({ organisationId, actorId: user.userId, action: 'automation.exception.resolved', resourceType: 'OperationalException', resourceId: id, metadata: { resolution: dto.resolution.slice(0, 500) } }, tx);
      return updated;
    });
  }

  @Get('activity')
  @RequirePermissions('ai.copilot.use')
  async activity(@CurrentUser() user: AuthUser, @Query() query: Record<string, string>) {
    const organisationId = user.organisationId!; const page = pageValue(query.page, 1, 1000000); const pageSize = pageValue(query.pageSize, 25, 100);
    const where = { organisationId, ...(query.status ? { status: query.status.slice(0, 30) } : {}) };
    const [items, total] = await Promise.all([this.prisma.aiAgentExecution.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }), this.prisma.aiAgentExecution.count({ where })]);
    return jsonSafe({ items, page, pageSize, total });
  }

  @Get('analytics')
  @RequirePermissions('ai.copilot.use')
  async analytics(@CurrentUser() user: AuthUser) {
    const organisationId = user.organisationId!;
    const [messages, executions, deals, accepted, orders, reservations, exceptions, aiUsage, paidRevenue] = await Promise.all([
      this.prisma.whatsAppMessage.count({ where: { organisationId, direction: 'INBOUND' } }),
      this.prisma.aiAgentExecution.aggregate({ where: { organisationId }, _count: { _all: true }, _sum: { durationMs: true, inputTokens: true, outputTokens: true, estimatedCostMinor: true } }),
      this.prisma.whatsAppDeal.count({ where: { organisationId } }),
      this.prisma.whatsAppDeal.count({ where: { organisationId, acceptedAt: { not: null } } }),
      this.prisma.tradeOrder.count({ where: { organisationId } }),
      this.prisma.warehouseBooking.count({ where: { organisationId, status: 'APPROVED' } }),
      this.prisma.operationalException.count({ where: { organisationId, status: 'OPEN' } }),
      this.prisma.aiUsageRecord.aggregate({ where: { organisationId }, _count: { _all: true }, _sum: { durationMs: true, inputTokens: true, outputTokens: true, estimatedCostMinor: true, providerCostMinor: true } }),
      this.prisma.tradeOrder.aggregate({ where: { organisationId, status: 'PAID' }, _sum: { totalMinor: true } }),
    ]);
    return jsonSafe({ requestsHandled: messages, executions: executions._count._all, dealsStarted: deals, acceptedDeals: accepted, conversionRate: deals ? accepted / deals : 0, aiGeneratedOrders: orders, warehouseReservations: reservations, openExceptions: exceptions, executionLatencyMs: executions._sum.durationMs ?? 0, tokenUsage: { input: aiUsage._sum.inputTokens ?? 0, output: aiUsage._sum.outputTokens ?? 0 }, estimatedCostMinor: aiUsage._sum.estimatedCostMinor ?? 0n, providerCostMinor: aiUsage._sum.providerCostMinor ?? 0n, attributablePaidOrderRevenueMinor: paidRevenue._sum.totalMinor ?? 0n });
  }
}
