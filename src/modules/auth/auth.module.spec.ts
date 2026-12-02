import { AuthService, encodeTotpSecret, passwordResetClaimWhere, refreshTokenClaimWhere, totpCode, verifyTotp } from './auth.module';
import { createHash } from 'crypto';

describe('password recovery workflow', () => {
  it('generates and validates RFC-style six-digit TOTP codes with a bounded clock window', () => {
    const secret = encodeTotpSecret(Buffer.from('12345678901234567890'));
    const timestamp = 1_700_000_000_000;
    const code = totpCode(secret, timestamp);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotp(secret, code, timestamp)).toBe(true);
    expect(verifyTotp(secret, code, timestamp + 120_000)).toBe(false);
  });

  function service(overrides: any = {}) {
    const prisma = { user: { findUnique: jest.fn() }, $transaction: jest.fn(async (callback: any) => callback({})) , ...overrides.prisma };
    const outbox = { enqueue: jest.fn() };
    const audit = { record: jest.fn() };
    return { service: new AuthService(prisma as any, { sign: jest.fn() } as any, outbox as any, audit as any, { encrypt: jest.fn(), decrypt: jest.fn() } as any), prisma, outbox, audit };
  }

  it('does not reveal whether an email is registered', async () => {
    const unknown = service(); unknown.prisma.user.findUnique.mockResolvedValue(null);
    const inactive = service(); inactive.prisma.user.findUnique.mockResolvedValue({ status: 'DISABLED' });
    await expect(unknown.service.requestPasswordReset({ email: 'missing@example.com' })).resolves.toEqual({ accepted: true });
    await expect(inactive.service.requestPasswordReset({ email: 'inactive@example.com' })).resolves.toEqual({ accepted: true });
    expect(unknown.outbox.enqueue).not.toHaveBeenCalled();
    expect(inactive.outbox.enqueue).not.toHaveBeenCalled();
  });

  it('creates a short-lived hashed-token delivery event for active users', async () => {
    const active = service();
    active.prisma.user.findUnique.mockResolvedValue({ id: 'u1', email: 'user@example.com', status: 'ACTIVE', memberships: [{ organisationId: 'org1' }] });
    active.prisma.$transaction.mockImplementation(async (callback: any) => callback({ passwordResetToken: { updateMany: jest.fn(), create: jest.fn() } }));
    await expect(active.service.requestPasswordReset({ email: 'USER@example.com' })).resolves.toEqual({ accepted: true });
    expect(active.outbox.enqueue).toHaveBeenCalledWith(expect.objectContaining({ organisationId: 'org1', eventType: 'auth.password_reset_requested', payload: expect.objectContaining({ email: 'user@example.com', resetToken: expect.any(String) }) }), expect.anything());
    expect(active.outbox.enqueue.mock.calls[0][1]).not.toHaveProperty('resetToken');
  });

  it('rejects unknown, used and expired reset tokens', async () => {
    const target = service();
    target.prisma.$transaction.mockImplementation(async (callback: any) => callback({ passwordResetToken: { findUnique: jest.fn().mockResolvedValue(null), updateMany: jest.fn() } }));
    await expect(target.service.confirmPasswordReset({ token: 'a'.repeat(32), password: 'Long-enough-password!' })).rejects.toThrow('invalid or expired');
  });

  it('claims refresh tokens with a single-use compare-and-set predicate', async () => {
    expect(refreshTokenClaimWhere('token-1', 'hash-1')).toEqual({ id: 'token-1', tokenHash: 'hash-1', usedAt: null, revokedAt: null });
    const token = { id: 'token-1', tokenHash: 'hash-1', usedAt: null, revokedAt: null, expiresAt: new Date(Date.now() + 60_000), sessionId: 'session-1', session: { organisationId: 'org-1', revokedAt: null, user: { id: 'user-1', status: 'ACTIVE', memberships: [{ organisationId: 'org-1', status: 'ACTIVE', role: { permissions: ['*'] } }] } } };
    const updateMany = jest.fn().mockResolvedValue({ count: 0 });
    const target = service({ prisma: { $transaction: jest.fn(async (callback: any) => callback({ refreshToken: { findUnique: jest.fn().mockResolvedValue(token), updateMany, create: jest.fn() } })) } });
    await expect(target.service.refresh({ refreshToken: 'raw-token' })).rejects.toThrow('Invalid or expired refresh token');
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: refreshTokenClaimWhere('token-1', expect.any(String)) }));
  });

  it('claims password-reset tokens with expiry and unused-state protection', async () => {
    const now = new Date();
    expect(passwordResetClaimWhere('reset-1', now)).toEqual({ id: 'reset-1', usedAt: null, expiresAt: { gt: now } });
    const target = service();
    const token = { id: 'reset-1', userId: 'user-1', usedAt: null, expiresAt: new Date(Date.now() + 60_000) };
    const updateMany = jest.fn().mockResolvedValue({ count: 0 });
    target.prisma.$transaction.mockImplementation(async (callback: any) => callback({ passwordResetToken: { findUnique: jest.fn().mockResolvedValue(token), updateMany }, user: { update: jest.fn() }, session: { updateMany: jest.fn() }, refreshToken: { updateMany: jest.fn() } }));
    await expect(target.service.confirmPasswordReset({ token: 'a'.repeat(32), password: 'Long-enough-password!' })).rejects.toThrow('invalid or expired');
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: 'reset-1', usedAt: null }) }));
  });

  it('consumes MFA recovery codes with an encrypted-list compare-and-set', async () => {
    const code = 'recovery-code';
    const hash = createHash('sha256').update(code).digest('hex');
    const target = service({ prisma: { user: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) } } });
    (target.service as any).secrets.decrypt.mockReturnValue(JSON.stringify([hash]));
    (target.service as any).secrets.encrypt.mockReturnValue('next-encrypted-list');
    await expect((target.service as any).verifyMfaCode({ id: 'user-1', mfaSecretEncrypted: null, mfaRecoveryCodesEncrypted: 'original-list' }, code)).resolves.toBe(false);
    expect(target.prisma.user.updateMany).toHaveBeenCalledWith({ where: { id: 'user-1', mfaRecoveryCodesEncrypted: 'original-list' }, data: { mfaRecoveryCodesEncrypted: 'next-encrypted-list' } });
  });
});
