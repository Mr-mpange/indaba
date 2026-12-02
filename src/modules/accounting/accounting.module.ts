import { Body, Controller, Get, Injectable, Module, Param, Post, Query, UseGuards, BadRequestException, ForbiddenException } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { parseMinorAmount } from '../../common/finance/minor-amount';

class JournalLineDto {
  @IsString() accountId!: string;
  @IsString() debitMinor = '0';
  @IsString() creditMinor = '0';
  @IsOptional() @IsString() memo?: string;
}
export function validateJournalLines(lines: Array<{ debitMinor: number | string | bigint; creditMinor: number | string | bigint }>): { debit: bigint; credit: bigint } {
  if (lines.length < 2) throw new BadRequestException('At least two journal lines are required');
  let debit = 0n; let credit = 0n;
  for (const line of lines) {
    let lineDebit: bigint; let lineCredit: bigint;
    lineDebit = parseMinorAmount(line.debitMinor, 'debitMinor'); lineCredit = parseMinorAmount(line.creditMinor, 'creditMinor');
    if (lineDebit < 0n || lineCredit < 0n) throw new BadRequestException('Journal amounts cannot be negative');
    if ((lineDebit > 0n) === (lineCredit > 0n)) throw new BadRequestException('Each line must contain either a debit or a credit');
    debit += lineDebit; credit += lineCredit;
  }
  if (debit !== credit) throw new BadRequestException('Journal entry is not balanced');
  return { debit, credit };
}
export function normalizeAccountingCurrency(raw: string): string { const currency = raw.trim().toUpperCase(); if (!['TZS', 'CNY', 'USD'].includes(currency)) throw new BadRequestException('Accounting currency must be TZS, CNY or USD'); return currency; }
export function normalizeAccountType(raw: string): string { const type = raw.trim().toUpperCase(); if (!['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'].includes(type)) throw new BadRequestException('Account type must be ASSET, LIABILITY, EQUITY, REVENUE or EXPENSE'); return type; }
export function isSerializableConflict(error: unknown) { return (error as { code?: string })?.code === 'P2034'; }
export function assertJournalReversible(status: string, reversalOfId?: string | null, reference?: string) {
  if (status !== 'POSTED') throw new BadRequestException('Only posted entries can be reversed');
  if (reversalOfId) throw new BadRequestException('Journal entry has already been reversed');
  if (reference?.startsWith('REV-')) throw new BadRequestException('Reversal entries cannot be reversed');
}
export function safeJournal(entry: any) { return { ...entry, lines: entry.lines?.map((line: any) => ({ ...line, debitMinor: line.debitMinor?.toString(), creditMinor: line.creditMinor?.toString() })) }; }
export class CreateAccountDto { @IsString() code!: string; @IsString() name!: string; @IsIn(['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE']) type!: string; @IsString() currency!: string; }
export class CreatePeriodDto { @IsDateString() startsAt!: string; @IsDateString() endsAt!: string; }
export class StatementRangeDto { @IsString() currency!: string; @IsOptional() @IsDateString() from?: string; @IsOptional() @IsDateString() to?: string; }
export class PostJournalDto {
  @IsString() reference!: string;
  @IsString() description!: string;
  @IsString() currency!: string;
  @ValidateNested({ each: true }) @Type(() => JournalLineDto) lines!: JournalLineDto[];
}

@Injectable()
export class AccountingService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private async serializable<T>(operation: () => Promise<T>) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try { return await operation(); } catch (error) {
        if (!isSerializableConflict(error) || attempt === 2) throw error;
        await new Promise(resolve => setTimeout(resolve, 10 * (attempt + 1)));
      }
    }
    throw new Error('Serializable accounting operation exhausted retries');
  }

  accounts(user: AuthUser) { return this.prisma.account.findMany({ where: { organisationId: user.organisationId! }, orderBy: { code: 'asc' } }); }

  async createAccount(user: AuthUser, dto: CreateAccountDto) {
    const code = dto.code.trim(); const name = dto.name.trim(); const type = normalizeAccountType(dto.type); const currency = normalizeAccountingCurrency(dto.currency);
    if (!code || !name || !type || !currency) throw new BadRequestException('Account code, name, type and currency are required');
    return this.prisma.$transaction(async tx => {
      const account = await tx.account.create({ data: { organisationId: user.organisationId!, code, name, type, currency } });
      await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'accounting.account.created', resourceType: 'Account', resourceId: account.id, metadata: { code, type, currency } }, tx);
      return account;
    });
  }

  async createPeriod(user: AuthUser, dto: CreatePeriodDto) {
    const startsAt = new Date(dto.startsAt); const endsAt = new Date(dto.endsAt);
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || !(startsAt < endsAt)) throw new BadRequestException('Accounting period must have a valid positive range');
    return this.serializable(() => this.prisma.$transaction(async tx => {
      const overlap = await tx.accountingPeriod.findFirst({ where: { organisationId: user.organisationId!, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } } });
      if (overlap) throw new BadRequestException('Accounting period overlaps an existing open period');
      const period = await tx.accountingPeriod.create({ data: { organisationId: user.organisationId!, startsAt, endsAt } });
      await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'accounting.period.created', resourceType: 'AccountingPeriod', resourceId: period.id, metadata: { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() } }, tx);
      return period;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
  }

  async post(user: AuthUser, dto: PostJournalDto) {
    const { debit, credit } = validateJournalLines(dto.lines ?? []);
    const currency = normalizeAccountingCurrency(dto.currency);
    const reference = dto.reference.trim(); const description = dto.description.trim();
    if (!reference || !description) throw new BadRequestException('Journal reference and description are required');
    return this.serializable(() => this.prisma.$transaction(async tx => {
      const period = await tx.accountingPeriod.findFirst({ where: { organisationId: user.organisationId!, status: 'OPEN', startsAt: { lte: new Date() }, endsAt: { gte: new Date() } } });
      if (!period) throw new BadRequestException('No open accounting period covers today');
      const accounts = await tx.account.findMany({ where: { organisationId: user.organisationId!, id: { in: dto.lines.map(line => line.accountId) }, active: true } });
      if (accounts.length !== new Set(dto.lines.map(line => line.accountId)).size) throw new ForbiddenException('Every account must be active and owned by the organisation');
      if (accounts.some(account => account.currency.toUpperCase() !== currency)) throw new BadRequestException('Journal currency must match every account currency');
      const entry = await tx.journalEntry.create({ data: { organisationId: user.organisationId!, periodId: period.id, createdById: user.userId, reference, description, currency, lines: { create: dto.lines.map(line => ({ accountId: line.accountId, debitMinor: BigInt(line.debitMinor), creditMinor: BigInt(line.creditMinor), memo: line.memo })) } }, include: { lines: true } });
      await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'accounting.journal.posted', resourceType: 'JournalEntry', resourceId: entry.id, metadata: { reference: dto.reference, debitMinor: debit.toString(), creditMinor: credit.toString() } }, tx);
      return entry;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
  }

  async closePeriod(user: AuthUser, id: string) {
    return this.serializable(() => this.prisma.$transaction(async tx => {
      const period = await tx.accountingPeriod.findFirst({ where: { id, organisationId: user.organisationId! } });
      if (!period) throw new BadRequestException('Accounting period not found');
      if (period.status !== 'OPEN') throw new BadRequestException('Only open accounting periods can be closed');
      const closed = await tx.accountingPeriod.update({ where: { id }, data: { status: 'CLOSED', closedAt: new Date(), closedById: user.userId } });
      await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'accounting.period.closed', resourceType: 'AccountingPeriod', resourceId: id, metadata: { startsAt: period.startsAt.toISOString(), endsAt: period.endsAt.toISOString() } }, tx);
      return closed;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
  }

  async trialBalance(user: AuthUser, dto: StatementRangeDto) {
    const currency = normalizeAccountingCurrency(dto.currency);
    const from = dto.from ? new Date(dto.from) : undefined; const to = dto.to ? new Date(dto.to) : undefined;
    if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime())) || (from && to && from > to)) throw new BadRequestException('Invalid trial balance date range');
    const postedAt = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
    const accounts = await this.prisma.account.findMany({ where: { organisationId: user.organisationId!, currency }, include: { lines: { where: { journalEntry: { organisationId: user.organisationId!, status: 'POSTED', currency, ...(dto.from || dto.to ? { postedAt } : {}) } }, select: { debitMinor: true, creditMinor: true } } }, orderBy: { code: 'asc' } });
    const rows = accounts.map(account => { const debit = account.lines.reduce((sum, line) => sum + line.debitMinor, 0n); const credit = account.lines.reduce((sum, line) => sum + line.creditMinor, 0n); return { accountId: account.id, code: account.code, name: account.name, type: account.type, currency, debitMinor: debit.toString(), creditMinor: credit.toString(), balanceMinor: (debit - credit).toString() }; });
    return { currency, range: { from: dto.from ?? null, to: dto.to ?? null }, rows, totals: { debitMinor: rows.reduce((sum, row) => sum + BigInt(row.debitMinor), 0n).toString(), creditMinor: rows.reduce((sum, row) => sum + BigInt(row.creditMinor), 0n).toString() } };
  }

  async financialStatements(user: AuthUser, dto: StatementRangeDto) {
    const currency = normalizeAccountingCurrency(dto.currency);
    const from = dto.from ? new Date(dto.from) : undefined;
    const to = dto.to ? new Date(dto.to) : undefined;
    if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime())) || (from && to && from > to)) throw new BadRequestException('Invalid financial statement date range');
    const createdAt = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
    const incurredAt = createdAt;
    const [issued, outstanding, approvedExpenses, settledPayables, customerFunds, trustedTransactionVolume, trialBalance] = await Promise.all([
      this.prisma.invoice.aggregate({ where: { organisationId: user.organisationId!, currency, status: { in: ['ISSUED', 'OVERDUE', 'PAID'] }, ...(from || to ? { createdAt } : {}) }, _sum: { totalMinor: true } }),
      this.prisma.invoice.aggregate({ where: { organisationId: user.organisationId!, currency, status: { in: ['ISSUED', 'OVERDUE'] }, ...(from || to ? { createdAt } : {}) }, _sum: { totalMinor: true } }),
      this.prisma.expense.aggregate({ where: { organisationId: user.organisationId!, currency, status: 'APPROVED', ...(from || to ? { incurredAt } : {}) }, _sum: { amountMinor: true } }),
      this.prisma.supplierPaymentRequest.aggregate({ where: { organisationId: user.organisationId!, currency, status: 'SETTLED', ...(from || to ? { settledAt: createdAt } : {}) }, _sum: { amountMinor: true } }),
      this.prisma.invoicePaymentAllocation.aggregate({ where: { organisationId: user.organisationId!, invoice: { currency }, ...(from || to ? { createdAt } : {}) }, _sum: { amountMinor: true } }),
      this.prisma.trustedTransaction.aggregate({ where: { organisationId: user.organisationId!, currency, status: { not: 'REVERSED' }, ...(from || to ? { occurredAt: createdAt } : {}) }, _sum: { amountMinor: true } }),
      this.trialBalance(user, dto),
    ]);
    const revenueMinor = trialBalance.rows.filter(row => row.type.toUpperCase() === 'REVENUE').reduce((sum, row) => sum + BigInt(row.creditMinor) - BigInt(row.debitMinor), 0n);
    const ledgerExpenseMinor = trialBalance.rows.filter(row => row.type.toUpperCase() === 'EXPENSE').reduce((sum, row) => sum + BigInt(row.debitMinor) - BigInt(row.creditMinor), 0n);
    return { currency, range: { from: dto.from ?? null, to: dto.to ?? null }, accountsReceivable: { issuedMinor: (issued._sum.totalMinor ?? 0n).toString(), outstandingMinor: (outstanding._sum.totalMinor ?? 0n).toString() }, accountsPayable: { settledSupplierPaymentsMinor: (settledPayables._sum.amountMinor ?? 0n).toString() }, customerFunds: { invoiceSettlementMinor: (customerFunds._sum.amountMinor ?? 0n).toString() }, grossTransactionVolumeMinor: (trustedTransactionVolume._sum.amountMinor ?? 0n).toString(), platformRevenueMinor: revenueMinor.toString(), revenueMinor: revenueMinor.toString(), expenseMinor: ledgerExpenseMinor.toString(), approvedExpenseRecordsMinor: (approvedExpenses._sum.amountMinor ?? 0n).toString(), trialBalance };
  }

  async reverse(user: AuthUser, id: string) {
    return this.serializable(() => this.prisma.$transaction(async tx => {
      const original = await tx.journalEntry.findFirst({ where: { id, organisationId: user.organisationId! }, include: { lines: true } });
      if (!original) throw new BadRequestException('Journal entry not found');
      assertJournalReversible(original.status, original.reversalOfId, original.reference);
      const period = await tx.accountingPeriod.findFirst({ where: { organisationId: user.organisationId!, status: 'OPEN', startsAt: { lte: new Date() }, endsAt: { gte: new Date() } } });
      if (!period) throw new BadRequestException('No open accounting period covers today');
      const reversal = await tx.journalEntry.create({ data: { organisationId: user.organisationId!, periodId: period.id, createdById: user.userId, reference: `REV-${original.reference}`, description: `Reversal of ${original.reference}`, currency: original.currency, lines: { create: original.lines.map(line => ({ accountId: line.accountId, debitMinor: line.creditMinor, creditMinor: line.debitMinor, memo: `Reversal of ${line.id}` })) } }, include: { lines: true } });
      await tx.journalEntry.update({ where: { id: original.id }, data: { status: 'REVERSED', reversalOfId: reversal.id } });
      await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'accounting.journal.reversed', resourceType: 'JournalEntry', resourceId: original.id, metadata: { reversalId: reversal.id, reference: original.reference } }, tx);
      return reversal;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
  }
}

@Controller('accounting') @UseGuards(JwtAuthGuard)
class AccountingController {
  constructor(private readonly service: AccountingService) {}
  @Get('accounts') @RequirePermissions('accounting.view') accounts(@CurrentUser() user: AuthUser) { return this.service.accounts(user); }
  @Post('accounts') @RequirePermissions('accounting.manage') account(@CurrentUser() user: AuthUser, @Body() dto: CreateAccountDto) { return this.service.createAccount(user, dto); }
  @Post('periods') @RequirePermissions('accounting.manage') period(@CurrentUser() user: AuthUser, @Body() dto: CreatePeriodDto) { return this.service.createPeriod(user, dto); }
  @Post('periods/:id/close') @RequirePermissions('accounting.period.close') closePeriod(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.service.closePeriod(user, id); }
  @Get('trial-balance') @RequirePermissions('accounting.view') trialBalance(@CurrentUser() user: AuthUser, @Query() dto: StatementRangeDto) { return this.service.trialBalance(user, dto); }
  @Get('financial-statements') @RequirePermissions('accounting.view') financialStatements(@CurrentUser() user: AuthUser, @Query() dto: StatementRangeDto) { return this.service.financialStatements(user, dto); }
  @Post('journals') @RequirePermissions('accounting.post') journal(@CurrentUser() user: AuthUser, @Body() dto: PostJournalDto) { return this.service.post(user, dto).then(safeJournal); }
  @Post('journals/:id/reverse') @RequirePermissions('accounting.reverse') reverse(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.service.reverse(user, id).then(safeJournal); }
}

@Module({ imports: [JwtModule.register({})], controllers: [AccountingController], providers: [AccountingService, JwtAuthGuard] })
export class AccountingModule {}
