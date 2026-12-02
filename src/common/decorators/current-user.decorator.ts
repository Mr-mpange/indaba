import { createParamDecorator, ExecutionContext } from '@nestjs/common';
export type AuthUser = { userId: string; sessionId: string; organisationId?: string; permissions: string[]; platformAdmin?: boolean };
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user);
