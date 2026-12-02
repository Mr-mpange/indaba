import { BadRequestException, Body, Controller, Get, Injectable, Module, Param, Post, Query, UseGuards } from '@nestjs/common';
import { IsOptional, IsString, IsUrl, MaxLength, MinLength } from 'class-validator';
import { JwtModule } from '@nestjs/jwt';
import { PrismaService } from '../../common/prisma/prisma.service';
import { SecretBoxService } from '../../common/security/secret-box.service';
import { AuditService } from '../../common/audit/audit.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { isIP } from 'net';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { assertSafeResolvedProviderEndpoint } from '../../common/security/network.rules';

export class ConfigureProviderDto { @IsString() @MinLength(2) name!: string; @IsString() providerType!: string; @IsUrl({ require_tld: false }) baseUrl!: string; @IsOptional() @IsString() apiKey?: string; @IsOptional() @IsString() model?: string; @IsOptional() @IsString() capabilities?: string; }
export class FeatureAssignmentDto { @IsString() @MinLength(2) @MaxLength(100) feature!: string; @IsString() @MinLength(1) @MaxLength(200) model!: string; }
export class AiUsageQueryDto { @IsOptional() @IsString() feature?: string; @IsOptional() @IsString() status?: string; @IsOptional() @IsString() from?: string; @IsOptional() @IsString() to?: string; @IsOptional() @IsString() page?: string; @IsOptional() @IsString() pageSize?: string; }
export const supportedAiProviderTypes = ['OPENAI_COMPATIBLE', 'LM_STUDIO', 'OLLAMA', 'HOSTED', 'GEMINI'] as const;
export const supportedAiFeatures = ['text_generation', 'vision', 'embeddings', 'speech_recognition', 'translation', 'receipt_extraction', 'product_sourcing_extraction', 'copilot', 'document_extraction', 'document_embedding', 'message_translation', 'speech_transcription', 'conversation_intelligence'] as const;
export function normalizeProviderType(raw: string) { const value = raw.trim().toUpperCase().replaceAll('-', '_'); if (!(supportedAiProviderTypes as readonly string[]).includes(value)) throw new BadRequestException(`Unsupported AI provider type: ${raw}`); return value; }
export function normalizeAiFeature(raw: string) { const value = raw.trim(); if (!(supportedAiFeatures as readonly string[]).includes(value)) throw new BadRequestException(`Unsupported AI feature: ${raw}`); return value; }
export function parseProviderCapabilities(raw?: string): unknown {
  if (raw === undefined) return undefined;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new BadRequestException('capabilities must be valid JSON'); }
  if (Array.isArray(parsed)) {
    if (!parsed.length || parsed.some(item => typeof item !== 'string' || !item.trim())) throw new BadRequestException('capabilities must be a non-empty string array');
    return parsed.map(item => item.trim().toLowerCase());
  }
  if (!parsed || typeof parsed !== 'object') throw new BadRequestException('capabilities must be a JSON object or string array');
  const entries = Object.entries(parsed as Record<string, unknown>);
  if (entries.some(([key, value]) => !key.trim() || typeof value !== 'boolean')) throw new BadRequestException('capabilities object values must be boolean');
  return Object.fromEntries(entries.map(([key, value]) => [key.trim().toLowerCase(), value]));
}
export function providerSupportsFeature(capabilities: unknown, feature: string): boolean {
  if (capabilities === null || capabilities === undefined) return true;
  const normalized = feature.trim().toLowerCase();
  const aliases: Record<string, string[]> = {
    vision: ['vision'],
    embeddings: ['embeddings', 'embedding'],
    document_embedding: ['embeddings', 'embedding', 'document_embedding'],
    speech_recognition: ['speech', 'speech_recognition', 'transcription'],
    speech_transcription: ['speech', 'speech_recognition', 'transcription'],
    translation: ['translation'],
    message_translation: ['translation', 'message_translation'],
  };
  const candidates = [normalized, ...(aliases[normalized] ?? [])];
  if (Array.isArray(capabilities)) return candidates.some(candidate => capabilities.some(item => typeof item === 'string' && item.trim().toLowerCase() === candidate));
  if (typeof capabilities === 'object') {
    const object = capabilities as Record<string, unknown>;
    const explicit = candidates.find(candidate => Object.prototype.hasOwnProperty.call(object, candidate));
    return explicit === undefined ? true : object[explicit] === true;
  }
  return true;
}
export function providerHealthPath(providerType: string) { const type = providerType.trim().toUpperCase(); return type === 'OLLAMA' ? '/api/tags' : type === 'GEMINI' ? '/models' : '/v1/models'; }
export function providerInferenceText(payload: Record<string, any>, providerType: string) {
  if (providerType.toUpperCase() === 'OLLAMA') return typeof payload.response === 'string' ? payload.response : '';
  const content = payload.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map(part => typeof part === 'string' ? part : typeof part?.text === 'string' ? part.text : '').join('');
  return typeof payload.output_text === 'string' ? payload.output_text : '';
}
export function assertSafeProviderUrl(raw: string) {
  let parsed: URL;
  try { parsed = new URL(raw); } catch { throw new Error('Provider URL is invalid'); }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const blocked = new Set(['169.254.169.254', 'metadata.google.internal', 'metadata', '0.0.0.0']);
  if (!['localhost', '127.0.0.1', '::1'].includes(hostname) && (hostname.endsWith('.internal') || hostname.endsWith('.local'))) throw new Error('Provider URL is not allowed');
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || blocked.has(hostname)) throw new Error('Provider URL is not allowed');
  const version = isIP(hostname);
  if (version === 4) { const octets = hostname.split('.').map(Number); const [a, b] = octets; if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || a >= 224) throw new Error('Private provider endpoints are not allowed'); }
  if (version === 6 && hostname !== '::1' && (hostname.startsWith('fc') || hostname.startsWith('fd') || hostname.startsWith('fe80') || hostname.startsWith('::ffff:'))) throw new Error('Private provider endpoints are not allowed');
}
@Injectable()
export class AiAdminService {
  constructor(private readonly prisma: PrismaService, private readonly secrets: SecretBoxService, private readonly audit: AuditService) {}
  list(user: AuthUser) { return this.prisma.aiProviderConfig.findMany({ where: { organisationId: user.organisationId! }, select: { id: true, name: true, providerType: true, baseUrl: true, model: true, capabilities: true, status: true, lastCheckedAt: true, lastError: true, lastInferenceAt: true, lastInferenceError: true, createdAt: true, updatedAt: true } }); }
  async usage(user: AuthUser, query: AiUsageQueryDto) { const page = Math.max(1, Number(query.page ?? 1) || 1); const pageSize = Math.min(100, Math.max(1, Number(query.pageSize ?? 25) || 25)); const from = query.from ? new Date(query.from) : undefined; const to = query.to ? new Date(query.to) : undefined; if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime())) || (from && to && from > to)) throw new BadRequestException('Invalid AI usage date range'); const where = { organisationId: user.organisationId!, ...(query.feature ? { feature: query.feature } : {}), ...(query.status ? { status: query.status } : {}), ...((from || to) ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}) }; const [records, total, aggregate] = await Promise.all([this.prisma.aiUsageRecord.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize }), this.prisma.aiUsageRecord.count({ where }), this.prisma.aiUsageRecord.aggregate({ where, _sum: { inputTokens: true, outputTokens: true, estimatedCostMinor: true, providerCostMinor: true } })]); return { page, pageSize, total, totals: { inputTokens: aggregate._sum.inputTokens ?? 0, outputTokens: aggregate._sum.outputTokens ?? 0, estimatedCostMinor: (aggregate._sum.estimatedCostMinor ?? 0n).toString(), providerCostMinor: (aggregate._sum.providerCostMinor ?? 0n).toString() }, records: records.map(record => ({ ...record, estimatedCostMinor: record.estimatedCostMinor?.toString() ?? null, providerCostMinor: record.providerCostMinor?.toString() ?? null })) }; }
  async configure(user: AuthUser, dto: ConfigureProviderDto) { const providerType = normalizeProviderType(dto.providerType); assertSafeProviderUrl(dto.baseUrl); const capabilities = parseProviderCapabilities(dto.capabilities); const encryptedApiKey = dto.apiKey ? this.secrets.encrypt(dto.apiKey) : undefined; await this.prisma.$transaction(async tx => { const saved = await tx.aiProviderConfig.upsert({ where: { organisationId_name: { organisationId: user.organisationId!, name: dto.name } }, update: { providerType, baseUrl: dto.baseUrl, ...(encryptedApiKey ? { apiKeyEncrypted: encryptedApiKey } : {}), ...(capabilities !== undefined ? { capabilities: capabilities as any } : {}), model: dto.model?.trim() || undefined, status: 'CONFIGURED', lastError: null, lastInferenceError: null }, create: { organisationId: user.organisationId!, name: dto.name, providerType, baseUrl: dto.baseUrl, apiKeyEncrypted: encryptedApiKey ?? null, capabilities: capabilities as any, model: dto.model?.trim() || undefined } }); await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'ai_provider.configured', resourceType: 'AiProviderConfig', resourceId: saved.id, metadata: { providerType, model: saved.model ?? null, capabilities: saved.capabilities ?? null } }, tx); }); return this.list(user); }
  async test(user: AuthUser, id: string) { const provider = await this.prisma.aiProviderConfig.findFirstOrThrow({ where: { id, organisationId: user.organisationId! } }); assertSafeProviderUrl(provider.baseUrl); const headers: Record<string, string> = {}; if (provider.apiKeyEncrypted) headers.Authorization = `Bearer ${this.secrets.decrypt(provider.apiKeyEncrypted)}`; let status: 'CONNECTED' | 'FAILED' = 'FAILED'; let lastError: string | null = null; try { await assertSafeResolvedProviderEndpoint(provider.baseUrl); const response = await fetch(`${provider.baseUrl.replace(/\/$/, '')}${providerHealthPath(provider.providerType)}`, { redirect: 'manual', headers, signal: AbortSignal.timeout(10_000) }); if (!response.ok) throw new Error(`HTTP ${response.status}`); status = 'CONNECTED'; } catch (error) { lastError = error instanceof Error ? error.message : 'Provider health check failed'; } await this.prisma.$transaction(async tx => { await tx.aiProviderConfig.update({ where: { id }, data: { status, lastCheckedAt: new Date(), lastError } }); await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'ai_provider.health_checked', resourceType: 'AiProviderConfig', resourceId: id, metadata: { status, lastError } }, tx); }); return { id, status, lastError }; }
  async testInference(user: AuthUser, id: string) {
    const provider = await this.prisma.aiProviderConfig.findFirstOrThrow({ where: { id, organisationId: user.organisationId! } });
    assertSafeProviderUrl(provider.baseUrl);
    const isOllama = provider.providerType.toLowerCase() === 'ollama';
    const isGemini = provider.providerType.toUpperCase() === 'GEMINI';
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (provider.apiKeyEncrypted) headers.Authorization = `Bearer ${this.secrets.decrypt(provider.apiKeyEncrypted)}`;
    let status: 'SUCCEEDED' | 'FAILED' = 'FAILED';
    let errorMessage: string | null = null;
    const startedAt = Date.now();
    try {
      await assertSafeResolvedProviderEndpoint(provider.baseUrl);
      const base = provider.baseUrl.replace(/\/$/, '');
      const endpoint = isOllama ? `${base}/api/generate` : `${base}${isGemini ? '/chat/completions' : '/v1/chat/completions'}`;
      const body = isOllama
        ? { model: provider.model, prompt: 'Reply briefly to confirm the model is ready.', stream: false }
        : { model: provider.model, temperature: 0, max_tokens: 64, ...(isGemini ? { reasoning_effort: 'minimal' } : {}), messages: [{ role: 'user', content: 'Reply briefly to confirm the model is ready.' }] };
      const response = await fetch(endpoint, { method: 'POST', redirect: 'manual', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
      const payload = await response.json().catch(() => ({})) as Record<string, any>;
      if (!response.ok) {
        if (isGemini && [401, 403].includes(response.status)) throw new Error(`Gemini rejected the API key or its project access (HTTP ${response.status}). Check the key in Google AI Studio.`);
        const providerMessage = payload.error?.message ?? payload.message;
        throw new Error(typeof providerMessage === 'string' && providerMessage.length < 400 ? providerMessage : `HTTP ${response.status}`);
      }
      if (payload.error) throw new Error(typeof payload.error.message === 'string' ? payload.error.message : 'Provider returned an inference error');
      if (!providerInferenceText(payload, provider.providerType).trim()) throw new Error('Gemini returned an empty response. Check that the API key can use this model, then retry.');
      status = 'SUCCEEDED';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Inference test failed';
    }
    const now = new Date();
    await this.prisma.$transaction(async tx => {
      await tx.aiProviderConfig.update({ where: { id }, data: { status: status === 'SUCCEEDED' ? 'CONNECTED' : 'DEGRADED', lastInferenceAt: now, lastInferenceError: errorMessage, ...(status === 'SUCCEEDED' ? { lastError: null } : {}) } });
      await tx.aiUsageRecord.create({ data: { organisationId: user.organisationId!, userId: user.userId, feature: 'provider_inference_test', provider: provider.name, model: provider.model ?? 'unknown', status, durationMs: Date.now() - startedAt, error: errorMessage } });
      await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'ai_provider.inference_tested', resourceType: 'AiProviderConfig', resourceId: id, metadata: { status, error: errorMessage, durationMs: Date.now() - startedAt } }, tx);
    });
    return { id, status, error: errorMessage };
  }
  assignments(user: AuthUser) { return this.prisma.aiFeatureAssignment.findMany({ where: { organisationId: user.organisationId! }, include: { provider: { select: { id: true, name: true, providerType: true, status: true } } }, orderBy: { feature: 'asc' } }); }
  async assignFeature(user: AuthUser, providerId: string, dto: FeatureAssignmentDto) { const feature = normalizeAiFeature(dto.feature); const model = dto.model.trim(); if (!model) throw new BadRequestException('AI model is required'); return this.prisma.$transaction(async tx => { const provider = await tx.aiProviderConfig.findFirstOrThrow({ where: { id: providerId, organisationId: user.organisationId! } }); if (!['CONFIGURED', 'CONNECTED'].includes(provider.status)) throw new BadRequestException('Only a configured or connected AI provider can receive feature assignments'); if (!providerSupportsFeature(provider.capabilities, feature)) throw new BadRequestException(`Provider does not advertise capability for ${feature}`); const assignment = await tx.aiFeatureAssignment.upsert({ where: { organisationId_feature: { organisationId: user.organisationId!, feature } }, update: { providerId: provider.id, model, enabled: true }, create: { organisationId: user.organisationId!, providerId: provider.id, feature, model } }); await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'ai_feature.assigned', resourceType: 'AiFeatureAssignment', resourceId: assignment.id, metadata: { feature, providerId, model } }, tx); return assignment; }); }
}
@Controller('ai/providers') @UseGuards(JwtAuthGuard)
class AiAdminController { constructor(private readonly service: AiAdminService) {} @Get() @RequirePermissions('platform.ai.manage') list(@CurrentUser() user: AuthUser) { return this.service.list(user); } @Get('usage') @RequirePermissions('platform.ai.manage') usage(@CurrentUser() user: AuthUser, @Query() query: AiUsageQueryDto) { return this.service.usage(user, query); } @Get('features') @RequirePermissions('platform.ai.manage') assignments(@CurrentUser() user: AuthUser) { return this.service.assignments(user); } @Post() @RequirePermissions('platform.ai.manage') configure(@CurrentUser() user: AuthUser, @Body() dto: ConfigureProviderDto) { return this.service.configure(user, dto); } @Post(':id/test') @RequirePermissions('platform.ai.manage') test(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.service.test(user, id); } @Post(':id/inference-test') @RequirePermissions('platform.ai.manage') inferenceTest(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.service.testInference(user, id); } @Post(':id/features') @RequirePermissions('platform.ai.manage') assignFeature(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: FeatureAssignmentDto) { return this.service.assignFeature(user, id, dto); } }
@Module({ imports: [JwtModule.register({})], controllers: [AiAdminController], providers: [AiAdminService, JwtAuthGuard] }) export class AiAdminModule {}
