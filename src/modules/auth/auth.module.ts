import { BadRequestException, Body, Controller, Injectable, Module, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { IsEmail, IsString, MinLength } from 'class-validator';
import * as argon2 from 'argon2';
import { randomUUID, randomBytes, createHash, createHmac } from 'crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { OutboxService } from '../../common/outbox/outbox.service';
import { AuditService } from '../../common/audit/audit.service';
import { SecretBoxService } from '../../common/security/secret-box.service';

export class RegisterDto { @IsEmail() email!: string; @IsString() @MinLength(8) password!: string; @IsString() @MinLength(2) name!: string; @IsString() @MinLength(2) organisationName!: string; }
export class LoginDto { @IsEmail() email!: string; @IsString() password!: string; }
export class RefreshDto { @IsString() refreshToken!: string; }
export class PasswordResetRequestDto { @IsEmail() email!: string; }
export class PasswordResetConfirmDto { @IsString() @MinLength(32) token!: string; @IsString() @MinLength(8) password!: string; }
export class MfaVerifyDto { @IsString() @MinLength(20) mfaToken!: string; @IsString() @MinLength(6) code!: string; }
export class MfaCodeDto { @IsString() @MinLength(6) code!: string; }

const base32Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function encodeTotpSecret(bytes: Buffer) { let bits = ''; for (const byte of bytes) bits += byte.toString(2).padStart(8, '0'); let output = ''; for (let index = 0; index < bits.length; index += 5) output += base32Alphabet[parseInt(bits.slice(index, index + 5).padEnd(5, '0'), 2)]; return output; }
export function decodeTotpSecret(secret: string) { const clean = secret.replace(/=+$/g, '').toUpperCase(); let bits = ''; for (const char of clean) { const index = base32Alphabet.indexOf(char); if (index < 0) throw new BadRequestException('MFA secret is invalid'); bits += index.toString(2).padStart(5, '0'); } const bytes: number[] = []; for (let index = 0; index + 8 <= bits.length; index += 8) bytes.push(parseInt(bits.slice(index, index + 8), 2)); return Buffer.from(bytes); }
export function totpCode(secret: string, timestamp = Date.now()) { const counter = Math.floor(timestamp / 1000 / 30); const key = decodeTotpSecret(secret); const message = Buffer.alloc(8); message.writeBigUInt64BE(BigInt(counter)); const digest = createHmac('sha1', key).update(message).digest(); const offset = digest[digest.length - 1] & 0x0f; const number = (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000; return String(number).padStart(6, '0'); }
export function verifyTotp(secret: string, code: string, timestamp = Date.now()) { const normalized = code.trim(); return [-1, 0, 1].some(offset => totpCode(secret, timestamp + offset * 30_000) === normalized); }
export function refreshTokenClaimWhere(id: string, tokenHash: string) { return { id, tokenHash, usedAt: null, revokedAt: null }; }
export function passwordResetClaimWhere(id: string, now: Date) { return { id, usedAt: null, expiresAt: { gt: now } }; }

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService, private readonly outbox: OutboxService, private readonly audit: AuditService, private readonly secrets: SecretBoxService) {}
  async register(dto: RegisterDto) {
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    const result = await this.prisma.$transaction(async (tx) => {
      const role = await tx.role.create({ data: { name: 'Business Administrator', permissions: ['*'] } });
      const organisation = await tx.organisation.create({ data: { name: dto.organisationName, slug: `${dto.organisationName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${randomBytes(3).toString('hex')}` } });
      await tx.account.createMany({ data: ['TZS', 'CNY', 'USD'].flatMap(currency => [
        { organisationId: organisation.id, code: currency === 'TZS' ? '1000' : `1000-${currency}`, name: `Cash and Bank (${currency})`, type: 'ASSET', currency },
        { organisationId: organisation.id, code: currency === 'TZS' ? '1100' : `1100-${currency}`, name: `Accounts Receivable (${currency})`, type: 'ASSET', currency },
        { organisationId: organisation.id, code: currency === 'TZS' ? '2000' : `2000-${currency}`, name: `Accounts Payable (${currency})`, type: 'LIABILITY', currency },
        { organisationId: organisation.id, code: currency === 'TZS' ? '2100' : `2100-${currency}`, name: `Foreign Exchange Settlement Clearing (${currency})`, type: 'ASSET', currency },
        { organisationId: organisation.id, code: currency === 'TZS' ? '4000' : `4000-${currency}`, name: `Revenue (${currency})`, type: 'REVENUE', currency },
        { organisationId: organisation.id, code: currency === 'TZS' ? '5000' : `5000-${currency}`, name: `Operating Expenses (${currency})`, type: 'EXPENSE', currency },
      ]) });
      await tx.role.update({ where: { id: role.id }, data: { organisationId: organisation.id } });
      const user = await tx.user.create({ data: { email: dto.email.toLowerCase(), name: dto.name, passwordHash, status: 'ACTIVE', emailVerifiedAt: new Date() } });
      await tx.membership.create({ data: { userId: user.id, organisationId: organisation.id, roleId: role.id } });
      const trialPlan = await tx.subscriptionPlan.upsert({ where: { code: 'TRIAL' }, update: { features: { payment_receipts: true, supplier_payments: true, exchange: true, copilot: true, product_sourcing_extraction: true, document_extraction: true, message_translation: true, speech_transcription: true, document_embedding: true, conversation_intelligence: true } }, create: { code: 'TRIAL', name: 'Trial', currency: 'TZS', monthlyPriceMinor: 0n, features: { payment_receipts: true, supplier_payments: true, exchange: true, copilot: true, product_sourcing_extraction: true, document_extraction: true, message_translation: true, speech_transcription: true, document_embedding: true, conversation_intelligence: true }, quotas: { ai_requests: 100 } } });
      const trialStart = new Date(); const trialEnd = new Date(trialStart.getTime() + 14 * 86400000);
      await tx.organisationSubscription.create({ data: { organisationId: organisation.id, planId: trialPlan.id, status: 'TRIALING', currentPeriodStart: trialStart, currentPeriodEnd: trialEnd, trialEndsAt: trialEnd } });
      return { user, organisation };
    });
    return this.issue(result.user.id, result.organisation.id, ['*']);
  }
  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email.toLowerCase() }, include: { memberships: { include: { organisation: true, role: true } } } });
    if (!user || user.status !== 'ACTIVE' || !(await argon2.verify(user.passwordHash, dto.password))) throw new UnauthorizedException('Invalid credentials');
    const membership = user.memberships.find(item => item.status === 'ACTIVE');
    if (!membership) throw new UnauthorizedException('No organisation membership');
    if (user.mfaEnabled) {
      const mfaToken = this.jwt.sign({ purpose: 'mfa_login', userId: user.id, organisationId: membership.organisationId, permissions: membership.role.permissions }, { secret: process.env.JWT_ACCESS_SECRET, expiresIn: '5m' });
      return { mfaRequired: true, mfaToken, organisationId: membership.organisationId };
    }
    return this.issue(user.id, membership.organisationId, membership.role.permissions);
  }
  async verifyMfaLogin(dto: MfaVerifyDto) {
    let challenge: any;
    try { challenge = this.jwt.verify(dto.mfaToken, { secret: process.env.JWT_ACCESS_SECRET }); } catch { throw new UnauthorizedException('Invalid or expired MFA challenge'); }
    if (challenge?.purpose !== 'mfa_login' || !challenge.userId || !challenge.organisationId) throw new UnauthorizedException('Invalid MFA challenge');
    const user = await this.prisma.user.findUnique({ where: { id: challenge.userId }, include: { memberships: { where: { organisationId: challenge.organisationId, status: 'ACTIVE' }, include: { role: true } } } });
    const membership = user?.memberships[0];
    if (!user || user.status !== 'ACTIVE' || !user.mfaEnabled || !membership || !(await this.verifyMfaCode(user, dto.code))) throw new UnauthorizedException('Invalid MFA code');
    await this.prisma.securityEvent.create({ data: { organisationId: membership.organisationId, actorId: user.id, eventType: 'MFA_LOGIN_SUCCEEDED', metadata: { method: user.mfaSecretEncrypted && verifyTotp(this.secrets.decrypt(user.mfaSecretEncrypted), dto.code) ? 'TOTP' : 'RECOVERY_CODE' } } });
    return this.issue(user.id, membership.organisationId, membership.role.permissions);
  }
  async setupMfa(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.mfaEnabled) throw new BadRequestException('MFA is already enabled or the user is unavailable');
    const secret = encodeTotpSecret(randomBytes(20)); const recoveryCodes = Array.from({ length: 10 }, () => randomBytes(8).toString('base64url')); const hashes = recoveryCodes.map(code => createHash('sha256').update(code).digest('hex'));
    await this.prisma.user.update({ where: { id: userId }, data: { mfaSecretEncrypted: this.secrets.encrypt(secret), mfaRecoveryCodesEncrypted: this.secrets.encrypt(JSON.stringify(hashes)) } });
    return { secret, otpauthUrl: `otpauth://totp/MTC%20Global:${encodeURIComponent(user.email)}?secret=${secret}&issuer=MTC%20Global`, recoveryCodes, enabled: false };
  }
  async enableMfa(userId: string, dto: MfaCodeDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user?.mfaSecretEncrypted || user.mfaEnabled || !verifyTotp(this.secrets.decrypt(user.mfaSecretEncrypted), dto.code)) throw new BadRequestException('A valid enrollment code is required');
    const updated = await this.prisma.user.update({ where: { id: userId }, data: { mfaEnabled: true } });
    await this.prisma.securityEvent.create({ data: { actorId: userId, eventType: 'MFA_ENABLED' } });
    return { enabled: updated.mfaEnabled };
  }
  async disableMfa(userId: string, dto: MfaCodeDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user?.mfaEnabled || !(await this.verifyMfaCode(user, dto.code))) throw new UnauthorizedException('Invalid MFA code');
    await this.prisma.user.update({ where: { id: userId }, data: { mfaEnabled: false, mfaSecretEncrypted: null, mfaRecoveryCodesEncrypted: null } });
    await this.prisma.securityEvent.create({ data: { actorId: userId, eventType: 'MFA_DISABLED' } });
    return { enabled: false };
  }
  private async verifyMfaCode(user: { id: string; mfaSecretEncrypted: string | null; mfaRecoveryCodesEncrypted: string | null }, code: string) {
    if (user.mfaSecretEncrypted && verifyTotp(this.secrets.decrypt(user.mfaSecretEncrypted), code)) return true;
    if (!user.mfaRecoveryCodesEncrypted) return false;
    let hashes: string[]; try { hashes = JSON.parse(this.secrets.decrypt(user.mfaRecoveryCodesEncrypted)); } catch { return false; }
    const hash = createHash('sha256').update(code.trim()).digest('hex'); const index = hashes.indexOf(hash); if (index < 0) return false;
    hashes.splice(index, 1); const changed = await this.prisma.user.updateMany({ where: { id: user.id, mfaRecoveryCodesEncrypted: user.mfaRecoveryCodesEncrypted }, data: { mfaRecoveryCodesEncrypted: this.secrets.encrypt(JSON.stringify(hashes)) } }); return changed.count === 1;
  }
  async refresh(dto: RefreshDto) {
    const tokenHash = createHash('sha256').update(dto.refreshToken).digest('hex');
    return this.prisma.$transaction(async tx => {
      const token = await tx.refreshToken.findUnique({ where: { tokenHash }, include: { session: { include: { user: { include: { memberships: { include: { role: true } } } } } } } });
      if (!token || token.usedAt || token.revokedAt || token.expiresAt <= new Date() || token.session.revokedAt) throw new UnauthorizedException('Invalid or expired refresh token');
      const membership = token.session.user.memberships.find(item => item.organisationId === token.session.organisationId && item.status === 'ACTIVE'); if (!membership || !token.session.organisationId || token.session.user.status !== 'ACTIVE') throw new UnauthorizedException('No active organisation membership');
      const nextRefresh = randomBytes(48).toString('base64url');
      const claimed = await tx.refreshToken.updateMany({ where: refreshTokenClaimWhere(token.id, tokenHash), data: { usedAt: new Date() } }); if (claimed.count !== 1) throw new UnauthorizedException('Invalid or expired refresh token');
      await tx.refreshToken.create({ data: { sessionId: token.sessionId, tokenHash: createHash('sha256').update(nextRefresh).digest('hex'), expiresAt: new Date(Date.now() + 30 * 86400000) } });
      const accessToken = this.jwt.sign({ userId: token.session.user.id, sessionId: token.sessionId, organisationId: membership.organisationId, permissions: membership.role.permissions }, { secret: process.env.JWT_ACCESS_SECRET, expiresIn: process.env.ACCESS_TOKEN_TTL ?? '15m' });
      return { accessToken, refreshToken: nextRefresh, expiresIn: process.env.ACCESS_TOKEN_TTL ?? '15m', organisationId: membership.organisationId };
    });
  }
  async requestPasswordReset(dto: PasswordResetRequestDto) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email.toLowerCase() }, include: { memberships: { select: { organisationId: true } } } });
    if (user?.status === 'ACTIVE') {
      const rawToken = randomBytes(48).toString('base64url'); const tokenHash = createHash('sha256').update(rawToken).digest('hex'); const expiresAt = new Date(Date.now() + 30 * 60_000);
      await this.prisma.$transaction(async tx => {
        await tx.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } });
        await tx.passwordResetToken.create({ data: { userId: user.id, tokenHash, expiresAt } });
        const organisationId = user.memberships[0]?.organisationId;
        await this.outbox.enqueue({ organisationId, eventType: 'auth.password_reset_requested', aggregateType: 'User', aggregateId: user.id, payload: { userId: user.id, email: user.email, resetToken: rawToken, expiresAt: expiresAt.toISOString() } }, tx);
        await this.audit.record({ organisationId, action: 'auth.password_reset_requested', resourceType: 'User', resourceId: user.id, metadata: { expiresAt: expiresAt.toISOString() } }, tx);
      });
    }
    return { accepted: true };
  }
  async confirmPasswordReset(dto: PasswordResetConfirmDto) {
    const tokenHash = createHash('sha256').update(dto.token).digest('hex'); const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    await this.prisma.$transaction(async tx => {
      const token = await tx.passwordResetToken.findUnique({ where: { tokenHash } });
      if (!token || token.usedAt || token.expiresAt <= new Date()) throw new BadRequestException('Password reset token is invalid or expired');
      const claimed = await tx.passwordResetToken.updateMany({ where: passwordResetClaimWhere(token.id, new Date()), data: { usedAt: new Date() } }); if (claimed.count !== 1) throw new BadRequestException('Password reset token is invalid or expired');
      await tx.user.update({ where: { id: token.userId }, data: { passwordHash } });
      await tx.session.updateMany({ where: { userId: token.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.refreshToken.updateMany({ where: { session: { userId: token.userId }, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.record({ action: 'auth.password_reset_completed', resourceType: 'User', resourceId: token.userId }, tx);
    });
    return { reset: true };
  }
  async logout(userId: string, sessionId: string) { await this.prisma.session.updateMany({ where: { id: sessionId, userId }, data: { revokedAt: new Date() } }); await this.prisma.refreshToken.updateMany({ where: { sessionId }, data: { revokedAt: new Date() } }); return { revoked: true }; }
  private async issue(userId: string, organisationId: string, permissions: string[]) {
    const sessionId = randomUUID();
    const accessToken = this.jwt.sign({ userId, sessionId, organisationId, permissions }, { secret: process.env.JWT_ACCESS_SECRET, expiresIn: process.env.ACCESS_TOKEN_TTL ?? '15m' });
    const refresh = randomBytes(48).toString('base64url');
    await this.prisma.session.create({ data: { id: sessionId, userId, organisationId, refreshTokens: { create: { tokenHash: createHash('sha256').update(refresh).digest('hex'), expiresAt: new Date(Date.now() + 30 * 86400000) } } } });
    return { accessToken, refreshToken: refresh, expiresIn: process.env.ACCESS_TOKEN_TTL ?? '15m', organisationId };
  }
}

@Controller('auth')
class AuthController {
  constructor(private readonly auth: AuthService) {}
  @Post('register') register(@Body() dto: RegisterDto) { return this.auth.register(dto); }
  @Post('login') login(@Body() dto: LoginDto) { return this.auth.login(dto); }
  @Post('refresh') refresh(@Body() dto: RefreshDto) { return this.auth.refresh(dto); }
  @Post('password-reset/request') requestPasswordReset(@Body() dto: PasswordResetRequestDto) { return this.auth.requestPasswordReset(dto); }
  @Post('password-reset/confirm') confirmPasswordReset(@Body() dto: PasswordResetConfirmDto) { return this.auth.confirmPasswordReset(dto); }
  @Post('mfa/verify') verifyMfa(@Body() dto: MfaVerifyDto) { return this.auth.verifyMfaLogin(dto); }
  @Post('mfa/setup') @UseGuards(JwtAuthGuard) setupMfa(@CurrentUser() user: AuthUser) { return this.auth.setupMfa(user.userId); }
  @Post('mfa/enable') @UseGuards(JwtAuthGuard) enableMfa(@CurrentUser() user: AuthUser, @Body() dto: MfaCodeDto) { return this.auth.enableMfa(user.userId, dto); }
  @Post('mfa/disable') @UseGuards(JwtAuthGuard) disableMfa(@CurrentUser() user: AuthUser, @Body() dto: MfaCodeDto) { return this.auth.disableMfa(user.userId, dto); }
  @Post('logout') @UseGuards(JwtAuthGuard) logout(@CurrentUser() user: AuthUser) { return this.auth.logout(user.userId, user.sessionId); }
}
@Module({ imports: [JwtModule.register({})], controllers: [AuthController], providers: [AuthService, JwtAuthGuard], exports: [AuthService] }) export class AuthModule {}
