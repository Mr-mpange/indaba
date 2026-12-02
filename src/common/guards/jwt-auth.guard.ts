import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import { AuthUser } from '../decorators/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly reflector: Reflector, private readonly prisma: PrismaService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const token = req.headers.authorization?.replace(/^Bearer\s+/i, '') || (req as any).cookies?.access_token;
    if (!token) throw new UnauthorizedException('Authentication required');
    try {
      const payload = this.jwt.verify<AuthUser>(token, { secret: process.env.JWT_ACCESS_SECRET });
      const session = await this.prisma.session.findFirst({ where: { id: payload.sessionId, userId: payload.userId, revokedAt: null, user: { status: 'ACTIVE' } }, include: { user: { include: { memberships: { where: { organisationId: payload.organisationId, status: 'ACTIVE' }, include: { role: true } } } } } });
      const membership = session?.user.memberships[0];
      if (!session || !membership || !payload.organisationId || session.organisationId !== payload.organisationId) throw new UnauthorizedException('Session is no longer active');
      req.user = { ...payload, platformAdmin: Boolean(session.user.platformAdmin) };
      const required = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [context.getHandler(), context.getClass()]) ?? [];
      const permissions = membership.role.permissions;
      req.user.permissions = permissions;
      if (required.length && !permissions.includes('*') && !required.every((permission) => permissions.includes(permission))) {
        throw new UnauthorizedException('Insufficient permission');
      }
      return true;
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new UnauthorizedException('Invalid or expired access token');
    }
  }
}
