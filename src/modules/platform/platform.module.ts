import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Module, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { IsEmail, IsEnum, IsIn, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { OrgStatus, UserStatus } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { AuthUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PlatformAdminGuard } from '../../common/guards/platform-admin.guard';

export class PlatformOrganisationQueryDto { @IsOptional() @IsEnum(OrgStatus) status?: OrgStatus; @IsOptional() @IsInt() @Min(1) page = 1; @IsOptional() @IsInt() @Min(1) pageSize = 25; }
export class PlatformUserQueryDto { @IsOptional() @IsEmail() email?: string; @IsOptional() @IsEnum(UserStatus) status?: UserStatus; @IsOptional() @IsInt() @Min(1) page = 1; @IsOptional() @IsInt() @Min(1) pageSize = 25; }
export class PlatformOrganisationStatusDto { @IsIn(['ACTIVE', 'SUSPENDED']) status!: OrgStatus; }
export const platformOrganisationTransitions: Record<OrgStatus, OrgStatus[]> = { ACTIVE: ['SUSPENDED'], SUSPENDED: ['ACTIVE'] };
export function platformOrganisationStatusWhere(id: string, status: OrgStatus) { return { id, status }; }

@Injectable()
export class PlatformService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}
  async organisations(query: PlatformOrganisationQueryDto) { const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 25)); const page = Math.max(1, query.page ?? 1); const where = query.status ? { status: query.status } : {}; const [organisations, total] = await Promise.all([this.prisma.organisation.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize, include: { _count: { select: { memberships: true, customers: true, suppliers: true } } } }), this.prisma.organisation.count({ where })]); return { page, pageSize, total, organisations }; }
  async organisationStatus(user: AuthUser, id: string, dto: PlatformOrganisationStatusDto) { return this.prisma.$transaction(async tx => { const organisation = await tx.organisation.findUnique({ where: { id } }); if (!organisation) throw new BadRequestException('Organisation not found'); if (!platformOrganisationTransitions[organisation.status]?.includes(dto.status)) throw new BadRequestException(`Invalid organisation transition ${organisation.status} -> ${dto.status}`); const changed = await tx.organisation.updateMany({ where: platformOrganisationStatusWhere(id, organisation.status), data: { status: dto.status } }); if (changed.count !== 1) throw new BadRequestException('Organisation status changed concurrently; retry the operation'); const updated = await tx.organisation.findUniqueOrThrow({ where: { id } }); await this.audit.record({ actorId: user.userId, action: 'platform.organisation.status_changed', resourceType: 'Organisation', resourceId: id, metadata: { from: organisation.status, to: updated.status } }, tx); return updated; }); }
  async users(query: PlatformUserQueryDto) { const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 25)); const page = Math.max(1, query.page ?? 1); const where = { ...(query.email ? { email: query.email.toLowerCase().trim() } : {}), ...(query.status ? { status: query.status } : {}) }; const [users, total] = await Promise.all([this.prisma.user.findMany({ where, select: { id: true, email: true, name: true, phone: true, status: true, platformAdmin: true, createdAt: true, memberships: { select: { organisationId: true, organisation: { select: { id: true, name: true, status: true } }, status: true, role: { select: { name: true, permissions: true } } } } }, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }), this.prisma.user.count({ where })]); return { page, pageSize, total, users }; }
}

@Controller('platform') @UseGuards(JwtAuthGuard, PlatformAdminGuard)
class PlatformController { constructor(private readonly service: PlatformService) {} @Get('organisations') organisations(@Query() query: PlatformOrganisationQueryDto) { return this.service.organisations(query); } @Post('organisations/:id/status') organisationStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: PlatformOrganisationStatusDto) { return this.service.organisationStatus(user, id, dto); } @Get('users') users(@Query() query: PlatformUserQueryDto) { return this.service.users(query); } }

@Module({ imports: [JwtModule.register({})], controllers: [PlatformController], providers: [PlatformService, JwtAuthGuard, PlatformAdminGuard] })
export class PlatformModule {}
