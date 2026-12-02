import { ForbiddenException } from '@nestjs/common';
import { validate } from 'class-validator';
import { PlatformAdminGuard } from '../../common/guards/platform-admin.guard';
import { platformOrganisationStatusWhere, platformOrganisationTransitions, PlatformOrganisationQueryDto, PlatformOrganisationStatusDto, PlatformUserQueryDto } from './platform.module';

function context(request: Record<string, unknown>) { return { switchToHttp: () => ({ getRequest: () => request }) } as any; }

describe('platform administration boundary', () => {
  it('rejects tenant administrators without the explicit platform-admin flag', () => {
    expect(() => new PlatformAdminGuard().canActivate(context({ user: { platformAdmin: false } }))).toThrow(ForbiddenException);
    expect(new PlatformAdminGuard().canActivate(context({ user: { platformAdmin: true } }))).toBe(true);
  });

  it('validates platform organisation and user queue filters', async () => {
    const organisationQuery = Object.assign(new PlatformOrganisationQueryDto(), { page: 0, pageSize: 0, status: 'INVALID' });
    const userQuery = Object.assign(new PlatformUserQueryDto(), { page: 0, pageSize: 0, email: 'not-an-email' });
    const status = Object.assign(new PlatformOrganisationStatusDto(), { status: 'INVALID' });
    expect((await validate(organisationQuery)).map(error => error.property)).toEqual(expect.arrayContaining(['page', 'pageSize', 'status']));
    expect((await validate(userQuery)).map(error => error.property)).toEqual(expect.arrayContaining(['page', 'pageSize', 'email']));
    expect((await validate(status)).map(error => error.property)).toContain('status');
  });

  it('allows only explicit organisation suspension and reactivation transitions', () => {
    expect(platformOrganisationTransitions.ACTIVE).toEqual(['SUSPENDED']);
    expect(platformOrganisationTransitions.SUSPENDED).toEqual(['ACTIVE']);
    expect(platformOrganisationStatusWhere('org-1', 'ACTIVE')).toEqual({ id: 'org-1', status: 'ACTIVE' });
  });
});
