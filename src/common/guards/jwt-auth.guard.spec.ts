import { UnauthorizedException } from '@nestjs/common';
import { JwtAuthGuard } from './jwt-auth.guard';

function context(request: Record<string, unknown>) {
  return { switchToHttp: () => ({ getRequest: () => request }), getHandler: () => ({}), getClass: () => ({}) } as any;
}

describe('JwtAuthGuard session authorization', () => {
  const payload = { userId: 'u1', sessionId: 's1', organisationId: 'o1', permissions: ['stale.permission'] };

  it('rejects a revoked session even when the access token is cryptographically valid', async () => {
    const prisma = { session: { findFirst: jest.fn().mockResolvedValue(null) } };
    const guard = new JwtAuthGuard({ verify: () => payload } as any, { getAllAndOverride: () => [] } as any, prisma as any);
    await expect(guard.canActivate(context({ headers: { authorization: 'Bearer token' } }))).rejects.toThrow(UnauthorizedException);
  });

  it('uses current membership permissions instead of stale token permissions', async () => {
    const prisma = { session: { findFirst: jest.fn().mockResolvedValue({ organisationId: 'o1', user: { memberships: [{ role: { permissions: ['payments.review'] } }] } }) } };
    const reflector = { getAllAndOverride: () => ['payments.review'] };
    const request: any = { headers: { authorization: 'Bearer token' } };
    const guard = new JwtAuthGuard({ verify: () => payload } as any, reflector as any, prisma as any);
    await expect(guard.canActivate(context(request))).resolves.toBe(true);
    expect(request.user.permissions).toEqual(['payments.review']);
  });
});
