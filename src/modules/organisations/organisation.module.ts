import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { UseGuards } from '@nestjs/common';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
@Injectable() class OrganisationService { constructor(private readonly prisma: PrismaService) {} get(id: string) { return this.prisma.organisation.findUniqueOrThrow({ where: { id }, include: { memberships: { include: { user: { select: { id: true, name: true, email: true } }, role: true } } } }); } }
@Controller('organisations') @UseGuards(JwtAuthGuard) class OrganisationController { constructor(private readonly service: OrganisationService) {} @Get('current') @RequirePermissions('organisation.view') current(@CurrentUser() user: AuthUser) { return this.service.get(user.organisationId!); } }
@Module({ imports: [JwtModule.register({})], controllers: [OrganisationController], providers: [OrganisationService, JwtAuthGuard] }) export class OrganisationModule {}
