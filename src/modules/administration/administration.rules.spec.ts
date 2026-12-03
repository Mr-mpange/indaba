import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ApprovalPolicyDto, assertTenantRoleAssignable, AuditEventListQueryDto, CreateMemberDto, MemberListQueryDto, membershipStatusWhere, normalizePolicyCurrency, normalizePolicyPermission, normalizeTenantRolePermissions, resolveOrganisationRoleTemplate, parsePolicyThreshold, roleAssignmentWhere, RoleDto, SecurityEventListQueryDto, SupportListQueryDto, supportStatusWhere, supportTransitions, UpdateMemberDto } from './administration.module';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';

describe('approval policy administration validation', () => {
  it('normalizes supported three-letter currencies and large thresholds', () => {
    expect(normalizePolicyCurrency(' tzs ')).toBe('TZS');
    expect(parsePolicyThreshold('9007199254740993')).toBe(9007199254740993n);
  });

  it('rejects malformed or non-positive thresholds and currencies', () => {
    expect(() => parsePolicyThreshold('-1')).toThrow(BadRequestException);
    expect(() => parsePolicyThreshold('1.5')).toThrow(BadRequestException);
    expect(() => parsePolicyThreshold('0')).toThrow(BadRequestException);
    expect(() => parsePolicyThreshold('9223372036854775808')).toThrow(/range/);
    expect(() => normalizePolicyCurrency('TZ')).toThrow(BadRequestException);
    expect(() => normalizePolicyCurrency('T3S')).toThrow(BadRequestException);
    expect(() => normalizePolicyCurrency('EUR')).toThrow(BadRequestException);
  });

  it('rejects empty or malformed approval permissions', () => {
    expect(normalizePolicyPermission(' payments.review ')).toBe('payments.review');
    expect(() => normalizePolicyPermission('  ')).toThrow(BadRequestException);
    expect(() => normalizePolicyPermission('permission with spaces')).toThrow(BadRequestException);
  });

  it('normalizes tenant role permissions without allowing wildcard privilege escalation', async () => {
    expect(normalizeTenantRolePermissions([' payments.view ', 'payments.view', 'payments.approve '])).toEqual(['payments.view', 'payments.approve']);
    expect(() => normalizeTenantRolePermissions(['*'])).toThrow(BadRequestException);
    expect(() => normalizeTenantRolePermissions([])).toThrow(BadRequestException);
    expect(resolveOrganisationRoleTemplate(' operator ', ['organisation.view', 'notifications.view', 'documents.manage', 'sourcing.view', 'sourcing.create', 'sourcing.manage', 'suppliers.view', 'suppliers.manage', 'procurement.view', 'procurement.manage', 'logistics.view', 'logistics.manage', 'warehouse.view', 'warehouse.enquire', 'warehouse.book', 'payments.view', 'payments.create', 'reports.view', 'crm.view', 'crm.manage']).name).toBe('Operator');
    expect(() => resolveOrganisationRoleTemplate('Super Admin', ['*'])).toThrow(/provisioned during registration/);
    expect(() => resolveOrganisationRoleTemplate('Customer', ['*'])).toThrow(BadRequestException);
    const dto = Object.assign(new RoleDto(), { name: 'Payments reviewer', permissions: [] });
    const errors = await validate(dto);
    expect(errors.map(error => error.property)).toContain('permissions');
    expect(() => assertTenantRoleAssignable(['payments.view'])).not.toThrow();
    expect(() => assertTenantRoleAssignable(['*'])).toThrow(ForbiddenException);
  });

  it('accepts expense approval as a configurable workflow', async () => {
    const dto = Object.assign(new ApprovalPolicyDto(), { workflow: 'EXPENSE_APPROVAL', currency: 'TZS', thresholdMinor: '100000', permission: 'accounting.expense.approve' });
    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('accepts adjustment approval as a configurable workflow', async () => {
    const dto = Object.assign(new ApprovalPolicyDto(), { workflow: 'ADJUSTMENT_APPROVAL', currency: 'USD', thresholdMinor: '1000', permission: 'accounting.adjustment.approve' });
    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('validates bounded member administration queues', async () => {
    const query = Object.assign(new MemberListQueryDto(), { page: 0, pageSize: 0, status: 'UNKNOWN' });
    const errors = await validate(query);
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['page', 'pageSize', 'status']));
  });

  it('requires valid user details, a role, and a strong temporary password for new members', async () => {
    const create = Object.assign(new CreateMemberDto(), { name: 'A', email: 'not-an-email', password: 'short', roleId: '' });
    const createErrors = await validate(create);
    expect(createErrors.map(error => error.property)).toEqual(expect.arrayContaining(['name', 'email', 'password']));

    const update = Object.assign(new UpdateMemberDto(), { name: 'Team member', email: 'member@example.com', roleId: 'role-id' });
    await expect(validate(update)).resolves.toHaveLength(0);
  });

  it('validates bounded support queues and lifecycle transitions', async () => {
    const query = Object.assign(new SupportListQueryDto(), { page: 0, pageSize: 0, status: 'UNKNOWN' });
    const errors = await validate(query);
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['page', 'pageSize', 'status']));
    expect(supportTransitions.OPEN).toContain('IN_PROGRESS');
    expect(supportTransitions.OPEN).not.toContain('RESOLVED');
    expect(supportTransitions.CLOSED).toEqual([]);
  });

  it('builds organisation-scoped compare-and-set predicates for admin workflows', () => {
    expect(membershipStatusWhere('membership-1', 'org-1', 'ACTIVE')).toEqual({ id: 'membership-1', organisationId: 'org-1', status: 'ACTIVE' });
    expect(supportStatusWhere('support-1', 'org-1', 'IN_PROGRESS')).toEqual({ id: 'support-1', organisationId: 'org-1', status: 'IN_PROGRESS' });
    expect(roleAssignmentWhere('membership-1', 'org-1', 'role-old')).toEqual({ id: 'membership-1', organisationId: 'org-1', roleId: 'role-old' });
  });

  it('validates bounded audit-event filters and pagination', async () => {
    const query = Object.assign(new AuditEventListQueryDto(), { from: 'not-a-date', page: 0, pageSize: 0 });
    const errors = await validate(query);
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['from', 'page', 'pageSize']));
  });

  it('validates bounded security-event filters and pagination', async () => {
    const query = Object.assign(new SecurityEventListQueryDto(), { from: 'not-a-date', page: 0, pageSize: 0, eventType: 'x'.repeat(121) });
    const errors = await validate(query);
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['from', 'page', 'pageSize', 'eventType']));
  });

  it('converts URL pagination strings into integers for security and audit queries', async () => {
    const security = plainToInstance(SecurityEventListQueryDto, { page: '1', pageSize: '50' });
    const audit = plainToInstance(AuditEventListQueryDto, { page: '2', pageSize: '25' });
    expect(security.page).toBe(1);
    expect(security.pageSize).toBe(50);
    expect(audit.page).toBe(2);
    expect(audit.pageSize).toBe(25);
    await expect(validate(security)).resolves.toHaveLength(0);
    await expect(validate(audit)).resolves.toHaveLength(0);
  });
});
