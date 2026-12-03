import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Module, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsDateString, IsEmail, IsEnum, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Prisma, UserStatus } from '@prisma/client';
import * as argon2 from 'argon2';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AuthUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { parseMinorAmount } from '../../common/finance/minor-amount';

export class MemberStatusDto { @IsIn(['ACTIVE', 'SUSPENDED', 'DISABLED']) status!: 'ACTIVE' | 'SUSPENDED' | 'DISABLED'; }
export class CreateMemberDto { @IsString() @MinLength(2) @MaxLength(120) name!: string; @IsEmail() @MaxLength(254) email!: string; @IsString() @MinLength(12) @MaxLength(128) password!: string; @IsString() roleId!: string; }
export class UpdateMemberDto { @IsString() @MinLength(2) @MaxLength(120) name!: string; @IsEmail() @MaxLength(254) email!: string; @IsString() roleId!: string; }
export class MemberListQueryDto { @IsOptional() @IsEnum(UserStatus) status?: UserStatus; @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1; @IsOptional() @Type(() => Number) @IsInt() @Min(1) pageSize = 25; }
export class RoleDto { @IsString() @MinLength(2) name!: string; @IsArray() @ArrayMinSize(1) @IsString({ each: true }) permissions!: string[]; }
export class SettingDto { @IsString() key!: string; @IsString() value!: string; }
export class ApprovalPolicyDto { @IsIn(['QUOTATION_APPROVAL', 'PURCHASE_ORDER_APPROVAL', 'RECEIPT_VERIFICATION', 'SUPPLIER_PAYMENT_APPROVAL', 'EXCHANGE_APPROVAL', 'EXPENSE_APPROVAL', 'ADJUSTMENT_APPROVAL']) workflow!: string; @IsString() currency!: string; @IsString() thresholdMinor!: string; @IsString() @MinLength(2) permission!: string; @IsOptional() active?: boolean; }
export class SupportDto { @IsString() subject!: string; @IsString() description!: string; @IsOptional() @IsIn(['LOW', 'NORMAL', 'HIGH', 'URGENT']) priority?: string; }
export class SupportStatusDto { @IsIn(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']) status!: string; @IsOptional() @IsString() resolutionNote?: string; }
export class FeedbackDto { @IsString() comment!: string; @IsOptional() @IsInt() @Min(1) @Max(5) rating?: number; }
export class SupportListQueryDto { @IsOptional() @IsIn(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']) status?: string; @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1; @IsOptional() @Type(() => Number) @IsInt() @Min(1) pageSize = 25; }
export class AuditEventListQueryDto { @IsOptional() @IsString() @MaxLength(120) action?: string; @IsOptional() @IsString() @MaxLength(120) resourceType?: string; @IsOptional() @IsDateString() from?: string; @IsOptional() @IsDateString() to?: string; @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1; @IsOptional() @Type(() => Number) @IsInt() @Min(1) pageSize = 25; }
export class SecurityEventListQueryDto { @IsOptional() @IsString() @MaxLength(120) eventType?: string; @IsOptional() @IsString() @MaxLength(20) severity?: string; @IsOptional() @IsDateString() from?: string; @IsOptional() @IsDateString() to?: string; @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1; @IsOptional() @Type(() => Number) @IsInt() @Min(1) pageSize = 25; }
function jsonValue(raw: string) { try { return JSON.parse(raw) as Prisma.InputJsonValue; } catch { throw new BadRequestException('Setting value must be valid JSON'); } }
export function validateAiNegotiationRules(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException('AI_NEGOTIATION_RULES must be a JSON object');
  const rules = value as Record<string, any>; const services = rules.services;
  if (!services || typeof services !== 'object' || Array.isArray(services) || !Object.keys(services).length) throw new BadRequestException('AI_NEGOTIATION_RULES.services must contain configured service prices');
  for (const [code, rawService] of Object.entries(services)) {
    const service = rawService as Record<string, any>;
    if (!/^[A-Za-z0-9._-]{1,80}$/.test(code) || !service || typeof service !== 'object') throw new BadRequestException('Service pricing entries require a valid service code and object');
    for (const field of ['standardPriceMinor', 'minimumPriceMinor']) if (typeof service[field] !== 'string' || !/^\d{1,18}$/.test(service[field])) throw new BadRequestException(`${code}.${field} must be an integer minor-unit string`);
    if (BigInt(service.minimumPriceMinor) <= 0n || BigInt(service.standardPriceMinor) < BigInt(service.minimumPriceMinor)) throw new BadRequestException(`${code} minimum price must be positive and no greater than standard price`);
    if (!['TZS', 'CNY', 'USD'].includes(String(service.currency).toUpperCase())) throw new BadRequestException(`${code}.currency must be TZS, CNY or USD`);
    const discount = service.maxDiscountPercent ?? 0;
    if (typeof discount !== 'number' || !Number.isFinite(discount) || discount < 0 || discount > 100) throw new BadRequestException(`${code}.maxDiscountPercent must be between 0 and 100`);
    const fee = service.serviceFeeMinor ?? '0';
    if (typeof fee !== 'string' || !/^\d{1,18}$/.test(fee)) throw new BadRequestException(`${code}.serviceFeeMinor must be an integer minor-unit string`);
    if (Array.isArray(service.terms) && service.terms.some((term: unknown) => typeof term !== 'string' || term.length > 500)) throw new BadRequestException(`${code}.terms must be an array of short strings`);
  }
  const validity = rules.quotationValidityHours ?? 24; const rounds = rules.maxNegotiationRounds ?? 3;
  if (!Number.isInteger(validity) || validity < 1 || validity > 168 || !Number.isInteger(rounds) || rounds < 1 || rounds > 10) throw new BadRequestException('Quotation validity must be 1-168 hours and negotiation rounds 1-10');
  return value as Prisma.InputJsonValue;
}
export function parsePolicyThreshold(raw: string) { return parseMinorAmount(raw, 'thresholdMinor', true); }
export function normalizePolicyCurrency(raw: string) { const currency = raw.trim().toUpperCase(); if (!['TZS', 'CNY', 'USD'].includes(currency)) throw new BadRequestException('currency must be TZS, CNY or USD'); return currency; }
export function normalizePolicyPermission(raw: string) { const permission = raw.trim(); if (!/^[A-Za-z][A-Za-z0-9._*-]{1,99}$/.test(permission)) throw new BadRequestException('permission must be a non-empty permission identifier'); return permission; }
export function normalizeTenantRolePermissions(raw: string[]) {
  if (!Array.isArray(raw) || raw.length === 0) throw new BadRequestException('A role must contain at least one permission');
  const permissions = [...new Set(raw.map(permission => normalizePolicyPermission(permission)))];
  if (permissions.includes('*')) throw new BadRequestException('Wildcard permissions can only be assigned by the platform bootstrap flow');
  return permissions;
}
const organisationRoleTemplates = [
  { name: 'Operator', permissions: ['organisation.view', 'notifications.view', 'documents.manage', 'sourcing.view', 'sourcing.create', 'sourcing.manage', 'suppliers.view', 'suppliers.manage', 'procurement.view', 'procurement.manage', 'logistics.view', 'logistics.manage', 'warehouse.view', 'warehouse.enquire', 'warehouse.book', 'payments.view', 'payments.create', 'reports.view', 'crm.view', 'crm.manage'] },
  { name: 'Warehouse & Logistics Staff', permissions: ['organisation.view', 'notifications.view', 'documents.manage', 'warehouse.view', 'warehouse.manage', 'logistics.view', 'logistics.manage'] },
  { name: 'Customer', permissions: ['organisation.view', 'notifications.view', 'documents.manage', 'sourcing.view', 'sourcing.create', 'payments.view', 'payments.create', 'logistics.view', 'warehouse.view', 'warehouse.enquire'] },
] as const;
export function resolveOrganisationRoleTemplate(rawName: string, rawPermissions: string[]) {
  const template = organisationRoleTemplates.find(role => role.name.toLocaleLowerCase() === rawName.trim().toLocaleLowerCase());
  if (!template) throw new BadRequestException('Only Operator, Warehouse & Logistics Staff, and Customer roles can be created here; Super Admin is provisioned during registration');
  const supplied = normalizeTenantRolePermissions(rawPermissions);
  const expected = new Set<string>(template.permissions);
  if (supplied.length !== expected.size || supplied.some(permission => !expected.has(permission))) throw new BadRequestException(`Permissions for ${template.name} are fixed by the organisation role template`);
  return { name: template.name, permissions: [...template.permissions] };
}
export function membershipStatusWhere(id: string, organisationId: string, status: UserStatus) { return { id, organisationId, status }; }
export function supportStatusWhere(id: string, organisationId: string, status: string) { return { id, organisationId, status }; }
export function roleAssignmentWhere(id: string, organisationId: string, roleId: string) { return { id, organisationId, roleId }; }
export function assertTenantRoleAssignable(permissions: string[]) { if (permissions.includes('*')) throw new ForbiddenException('Wildcard roles cannot be assigned through tenant administration'); }
export const supportTransitions: Record<string, string[]> = { OPEN: ['IN_PROGRESS', 'CLOSED'], IN_PROGRESS: ['RESOLVED', 'CLOSED'], RESOLVED: ['CLOSED', 'IN_PROGRESS'], CLOSED: [] };

@Injectable()
export class AdministrationService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}
  async createMember(user: AuthUser, dto: CreateMemberDto) {
    const email = dto.email.trim().toLowerCase();
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    try {
      return await this.prisma.$transaction(async tx => {
        const role = await tx.role.findFirst({ where: { id: dto.roleId, organisationId: user.organisationId! } });
        if (!role) throw new BadRequestException('Choose a role from this organisation');
        assertTenantRoleAssignable(role.permissions as string[]);
        const created = await tx.user.create({ data: { email, name: dto.name.trim(), passwordHash, status: 'ACTIVE', emailVerifiedAt: new Date(), memberships: { create: { organisationId: user.organisationId!, roleId: role.id, status: 'ACTIVE' } } }, include: { memberships: { where: { organisationId: user.organisationId! }, include: { role: true } } } });
        await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'admin.member.created', resourceType: 'Membership', resourceId: created.memberships[0].id, metadata: { targetUserId: created.id, roleId: role.id } }, tx);
        const { passwordHash: _passwordHash, ...safeUser } = created;
        return { ...safeUser, membership: created.memberships[0] };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('An account with this email already exists');
      throw error;
    }
  }
  async updateMember(user: AuthUser, targetUserId: string, dto: UpdateMemberDto) {
    const email = dto.email.trim().toLowerCase();
    try {
      return await this.prisma.$transaction(async tx => {
        const role = await tx.role.findFirst({ where: { id: dto.roleId, organisationId: user.organisationId! } });
        if (!role) throw new BadRequestException('Choose a role from this organisation');
        const membership = await tx.membership.findFirstOrThrow({ where: { userId: targetUserId, organisationId: user.organisationId! } });
        if (membership.roleId !== role.id) assertTenantRoleAssignable(role.permissions as string[]);
        const updatedUser = await tx.user.update({ where: { id: targetUserId }, data: { name: dto.name.trim(), email }, select: { id: true, name: true, email: true, phone: true, status: true, createdAt: true } });
        await tx.membership.update({ where: { id: membership.id }, data: { roleId: role.id } });
        await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'admin.member.updated', resourceType: 'Membership', resourceId: membership.id, metadata: { targetUserId, roleId: role.id } }, tx);
        return { ...updatedUser, membershipId: membership.id, role };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('An account with this email already exists');
      throw error;
    }
  }
  async members(user: AuthUser, query: MemberListQueryDto) { const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 25)); const page = Math.max(1, query.page ?? 1); const where = { organisationId: user.organisationId!, ...(query.status ? { status: query.status } : {}) }; const [members, total] = await Promise.all([this.prisma.membership.findMany({ where, include: { user: { select: { id: true, email: true, name: true, phone: true, status: true, createdAt: true } }, role: true }, orderBy: { createdAt: 'asc' }, skip: (page - 1) * pageSize, take: pageSize }), this.prisma.membership.count({ where })]); return { page, pageSize, total, members }; }
  roles(user: AuthUser) { return this.prisma.role.findMany({ where: { organisationId: user.organisationId! }, orderBy: { name: 'asc' } }); }
  async memberStatus(user: AuthUser, targetUserId: string, dto: MemberStatusDto) { if (targetUserId === user.userId && dto.status !== 'ACTIVE') throw new BadRequestException('Administrators cannot suspend or disable themselves'); return this.prisma.$transaction(async tx => { const membership = await tx.membership.findFirstOrThrow({ where: { organisationId: user.organisationId!, userId: targetUserId } }); const changed = await tx.membership.updateMany({ where: membershipStatusWhere(membership.id, user.organisationId!, membership.status), data: { status: dto.status } }); if (changed.count !== 1) throw new ConflictException('Membership status changed concurrently; reload and retry'); const updated = await tx.membership.findFirstOrThrow({ where: { id: membership.id, organisationId: user.organisationId! } }); await tx.auditEvent.create({ data: { organisationId: user.organisationId, actorId: user.userId, action: 'admin.member_status_changed', resourceType: 'Membership', resourceId: membership.id, metadata: { targetUserId, from: membership.status, status: updated.status } } }); return { id: targetUserId, membershipId: updated.id, status: updated.status }; }); }
  async createRole(user: AuthUser, dto: RoleDto) { const template = resolveOrganisationRoleTemplate(dto.name, dto.permissions); const name = template.name; const duplicate = await this.prisma.role.findFirst({ where: { organisationId: user.organisationId!, name: { equals: name, mode: 'insensitive' } }, select: { id: true } }); if (duplicate) throw new ConflictException('An organisation role with this name already exists'); const permissions = template.permissions; return this.prisma.$transaction(async tx => { const role = await tx.role.create({ data: { organisationId: user.organisationId!, name, permissions } }); await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'admin.role.created', resourceType: 'Role', resourceId: role.id, metadata: { permissions } }, tx); return role; }); }
  async assignRole(user: AuthUser, targetUserId: string, roleId: string) { return this.prisma.$transaction(async tx => { const role = await tx.role.findFirstOrThrow({ where: { id: roleId, organisationId: user.organisationId! } }); assertTenantRoleAssignable(role.permissions as string[]); const membership = await tx.membership.findFirstOrThrow({ where: { organisationId: user.organisationId!, userId: targetUserId } }); const changed = await tx.membership.updateMany({ where: roleAssignmentWhere(membership.id, user.organisationId!, membership.roleId), data: { roleId: role.id } }); if (changed.count !== 1) throw new ConflictException('Membership role changed concurrently; reload and retry'); const updated = await tx.membership.findFirstOrThrow({ where: { id: membership.id, organisationId: user.organisationId! } }); await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'admin.role.assigned', resourceType: 'Membership', resourceId: updated.id, metadata: { targetUserId, roleId } }, tx); return updated; }); }
  settings(user: AuthUser) { return this.prisma.organisationSetting.findMany({ where: { organisationId: user.organisationId! }, orderBy: { key: 'asc' } }); }
  async setSetting(user: AuthUser, dto: SettingDto) { const parsed = jsonValue(dto.value); const value = dto.key === 'AI_NEGOTIATION_RULES' ? validateAiNegotiationRules(parsed) : parsed; return this.prisma.$transaction(async tx => { const setting = await tx.organisationSetting.upsert({ where: { organisationId_key: { organisationId: user.organisationId!, key: dto.key } }, update: { value, updatedById: user.userId }, create: { organisationId: user.organisationId!, key: dto.key, value, updatedById: user.userId } }); await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'admin.setting.updated', resourceType: 'OrganisationSetting', resourceId: setting.id, metadata: { key: dto.key } }, tx); return setting; }); }
  approvalPolicies(user: AuthUser) { return this.prisma.approvalPolicy.findMany({ where: { organisationId: user.organisationId! }, orderBy: [{ workflow: 'asc' }, { currency: 'asc' }, { thresholdMinor: 'asc' }] }); }
  async setApprovalPolicy(user: AuthUser, dto: ApprovalPolicyDto) { const threshold = parsePolicyThreshold(dto.thresholdMinor); const currency = normalizePolicyCurrency(dto.currency); const permission = normalizePolicyPermission(dto.permission); return this.prisma.$transaction(async tx => { const policy = await tx.approvalPolicy.upsert({ where: { organisationId_workflow_currency_thresholdMinor: { organisationId: user.organisationId!, workflow: dto.workflow, currency, thresholdMinor: threshold } }, update: { permission, active: dto.active ?? true }, create: { organisationId: user.organisationId!, workflow: dto.workflow, currency, thresholdMinor: threshold, permission, active: dto.active ?? true } }); await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'admin.approval_policy.updated', resourceType: 'ApprovalPolicy', resourceId: policy.id, metadata: { workflow: policy.workflow, currency: policy.currency, thresholdMinor: policy.thresholdMinor.toString(), permission: policy.permission, active: policy.active } }, tx); return policy; }); }
  async securityEvents(user: AuthUser, query: SecurityEventListQueryDto) { const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 25)); const page = Math.max(1, query.page ?? 1); const from = query.from ? new Date(query.from) : undefined; const to = query.to ? new Date(query.to) : undefined; if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime())) || (from && to && from > to)) throw new BadRequestException('Invalid security event date range'); const createdAt = from || to ? { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } : undefined; const where = { organisationId: user.organisationId!, ...(query.eventType?.trim() ? { eventType: query.eventType.trim() } : {}), ...(query.severity?.trim() ? { severity: query.severity.trim().toUpperCase() } : {}), ...(createdAt ? { createdAt } : {}) }; const [events, total] = await Promise.all([this.prisma.securityEvent.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }), this.prisma.securityEvent.count({ where })]); return { page, pageSize, total, events }; }
  async auditEvents(user: AuthUser, query: AuditEventListQueryDto) { const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 25)); const page = Math.max(1, query.page ?? 1); const from = query.from ? new Date(query.from) : undefined; const to = query.to ? new Date(query.to) : undefined; if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime())) || (from && to && from > to)) throw new BadRequestException('Invalid audit event date range'); const createdAt = from || to ? { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } : undefined; const where = { organisationId: user.organisationId!, ...(query.action ? { action: query.action.trim() } : {}), ...(query.resourceType ? { resourceType: query.resourceType.trim() } : {}), ...(createdAt ? { createdAt } : {}) }; const [events, total] = await Promise.all([this.prisma.auditEvent.findMany({ where, include: { actor: { select: { id: true, name: true, email: true } } }, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }), this.prisma.auditEvent.count({ where })]); return { page, pageSize, total, events }; }
  support(user: AuthUser, query: SupportListQueryDto) { const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 25)); const page = Math.max(1, query.page ?? 1); const where = { organisationId: user.organisationId!, ...(query.status ? { status: query.status } : {}) }; return Promise.all([this.prisma.supportRequest.findMany({ where, include: { history: { orderBy: { createdAt: 'desc' }, take: 5 } }, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }), this.prisma.supportRequest.count({ where })]).then(([requests, total]) => ({ page, pageSize, total, requests })); }
  createSupport(user: AuthUser, dto: SupportDto) { return this.prisma.$transaction(async tx => { const request = await tx.supportRequest.create({ data: { organisationId: user.organisationId!, requesterId: user.userId, subject: dto.subject, description: dto.description, priority: dto.priority ?? 'NORMAL', history: { create: { actorId: user.userId, toStatus: 'OPEN', note: 'Support request created' } } } }); await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'admin.support.created', resourceType: 'SupportRequest', resourceId: request.id, metadata: { priority: request.priority } }, tx); return request; }); }
  async supportStatus(user: AuthUser, id: string, dto: SupportStatusDto) { return this.prisma.$transaction(async tx => { const request = await tx.supportRequest.findFirstOrThrow({ where: { id, organisationId: user.organisationId! } }); if (!supportTransitions[request.status]?.includes(dto.status)) throw new BadRequestException(`Invalid support transition ${request.status} -> ${dto.status}`); if (['RESOLVED', 'CLOSED'].includes(dto.status) && !dto.resolutionNote?.trim()) throw new BadRequestException('A resolution note is required when resolving or closing support'); const claimed = await tx.supportRequest.updateMany({ where: supportStatusWhere(id, user.organisationId!, request.status), data: { status: dto.status, ...(dto.resolutionNote !== undefined ? { resolutionNote: dto.resolutionNote.trim() } : {}) } }); if (claimed.count !== 1) throw new ConflictException('Support request changed concurrently; reload and retry'); const updated = await tx.supportRequest.findFirstOrThrow({ where: { id, organisationId: user.organisationId! } }); await tx.supportRequestHistory.create({ data: { supportRequestId: id, actorId: user.userId, fromStatus: request.status, toStatus: dto.status, note: dto.resolutionNote } }); await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'admin.support.status_changed', resourceType: 'SupportRequest', resourceId: id, metadata: { from: request.status, to: dto.status } }, tx); return updated; }); }
  feedback(user: AuthUser, dto: FeedbackDto) { return this.prisma.$transaction(async tx => { const feedback = await tx.feedback.create({ data: { organisationId: user.organisationId!, userId: user.userId, rating: dto.rating, comment: dto.comment } }); await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'admin.feedback.created', resourceType: 'Feedback', resourceId: feedback.id }, tx); return feedback; }); }
}

@Controller('admin') @UseGuards(JwtAuthGuard)
class AdministrationController {
  constructor(private readonly service: AdministrationService) {}
  @Get("members") @RequirePermissions("platform.users.manage") members(@CurrentUser() user: AuthUser, @Query() query: MemberListQueryDto) { return this.service.members(user, query); }
  @Post("members") @RequirePermissions("platform.users.manage", "platform.roles.manage") createMember(@CurrentUser() user: AuthUser, @Body() dto: CreateMemberDto) { return this.service.createMember(user, dto); }
  @Patch("members/:userId") @RequirePermissions("platform.users.manage", "platform.roles.manage") updateMember(@CurrentUser() user: AuthUser, @Param("userId") userId: string, @Body() dto: UpdateMemberDto) { return this.service.updateMember(user, userId, dto); }
  @Post("members/:userId/status") @RequirePermissions("platform.users.manage") memberStatus(@CurrentUser() user: AuthUser, @Param("userId") userId: string, @Body() dto: MemberStatusDto) { return this.service.memberStatus(user, userId, dto); }
  @Get("roles") @RequirePermissions("platform.roles.manage") roles(@CurrentUser() user: AuthUser) { return this.service.roles(user); }
  @Post("roles") @RequirePermissions("platform.roles.manage") createRole(@CurrentUser() user: AuthUser, @Body() dto: RoleDto) { return this.service.createRole(user, dto); }
  @Post("members/:userId/role/:roleId") @RequirePermissions("platform.roles.manage") assignRole(@CurrentUser() user: AuthUser, @Param("userId") userId: string, @Param("roleId") roleId: string) { return this.service.assignRole(user, userId, roleId); }
  @Get("settings") @RequirePermissions("platform.settings.manage") settings(@CurrentUser() user: AuthUser) { return this.service.settings(user); }
  @Post("settings") @RequirePermissions("platform.settings.manage") setSetting(@CurrentUser() user: AuthUser, @Body() dto: SettingDto) { return this.service.setSetting(user, dto); }
  @Get("approval-policies") @RequirePermissions("platform.settings.manage") approvalPolicies(@CurrentUser() user: AuthUser) { return this.service.approvalPolicies(user); }
  @Post("approval-policies") @RequirePermissions("platform.settings.manage") setApprovalPolicy(@CurrentUser() user: AuthUser, @Body() dto: ApprovalPolicyDto) { return this.service.setApprovalPolicy(user, dto); }
  @Get("security-events") @RequirePermissions("platform.security.view") security(@CurrentUser() user: AuthUser, @Query() query: SecurityEventListQueryDto) { return this.service.securityEvents(user, query); }
  @Get("audit-events") @RequirePermissions("platform.security.view") auditEvents(@CurrentUser() user: AuthUser, @Query() query: AuditEventListQueryDto) { return this.service.auditEvents(user, query); }
  @Get("support") @RequirePermissions("platform.support.view") support(@CurrentUser() user: AuthUser, @Query() query: SupportListQueryDto) { return this.service.support(user, query); }
  @Post("support") @RequirePermissions("platform.support.create") supportCreate(@CurrentUser() user: AuthUser, @Body() dto: SupportDto) { return this.service.createSupport(user, dto); }
  @Post("support/:id/status") @RequirePermissions("platform.support.manage") supportStatus(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() dto: SupportStatusDto) { return this.service.supportStatus(user, id, dto); }
  @Post("feedback") @RequirePermissions("platform.feedback.create") feedback(@CurrentUser() user: AuthUser, @Body() dto: FeedbackDto) { return this.service.feedback(user, dto); }
}
@Module({ imports: [JwtModule.register({})], controllers: [AdministrationController], providers: [AdministrationService, JwtAuthGuard] })
export class AdministrationModule {}
