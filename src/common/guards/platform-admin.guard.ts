import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Request } from 'express';
import { AuthUser } from '../decorators/current-user.decorator';

@Injectable()
export class PlatformAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const user = context.switchToHttp().getRequest<Request & { user?: AuthUser }>().user;
    if (!user?.platformAdmin) throw new ForbiddenException('Platform administrator access is required');
    return true;
  }
}
