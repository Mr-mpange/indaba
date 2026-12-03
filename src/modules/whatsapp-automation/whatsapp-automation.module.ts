import { BadRequestException, Body, Controller, Get, Headers, Injectable, Module, Param, Post, Query, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { Request, Response } from 'express';
import { PrismaService } from '../../common/prisma/prisma.service';
import { SecretBoxService } from '../../common/security/secret-box.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { BackgroundQueueService } from '../../common/queue/background-queue.service';
import { assertWebhookVerification, canSendFreeform, normalizeWhatsAppPhone, verifyMetaSignature } from './whatsapp.rules';
import { WhatsAppAgentService } from './whatsapp-agent.service';
import { FinanceModule } from '../finance/finance.module';
import { WhatsAppBusinessController } from './whatsapp-business.controller';
import { JwtModule } from '@nestjs/jwt';
import { SnippePaymentsModule } from '../snippe/snippe-payments.module';

export class WhatsAppConfigDto {
  @IsOptional() @IsString() @MaxLength(100) phoneNumberId?: string;
  @IsOptional() @IsString() @MaxLength(100) businessAccountId?: string;
  @IsOptional() @IsString() @MaxLength(100) metaAppId?: string;
  @IsOptional() @IsString() @MaxLength(100) metaBusinessId?: string;
  @IsOptional() @IsString() @MaxLength(300) graphApiUrl?: string;
  @IsOptional() @IsString() @MaxLength(20) apiVersion?: string;
  @IsOptional() @IsString() @MaxLength(500) accessToken?: string;
  @IsOptional() @IsString() @MaxLength(500) appSecret?: string;
  @IsOptional() @IsString() @MaxLength(500) verifyToken?: string;
  @IsOptional() @IsBoolean() enabled?: boolean;
}

@Injectable()
export class WhatsAppAutomationService {
  constructor(private readonly prisma: PrismaService, private readonly secrets: SecretBoxService, private readonly config: ConfigService, private readonly queue: BackgroundQueueService) {}

  async configure(user: AuthUser, dto: WhatsAppConfigDto) {
    if (!user.organisationId) throw new UnauthorizedException();
    const phoneNumberId = dto.phoneNumberId?.trim() || this.config.get<string>('WHATSAPP_PHONE_NUMBER_ID')?.trim();
    const accessToken = dto.accessToken || this.config.get<string>('WHATSAPP_ACCESS_TOKEN') || '';
    const appSecret = dto.appSecret || this.config.get<string>('META_APP_SECRET') || '';
    const verifyToken = dto.verifyToken || this.config.get<string>('WHATSAPP_VERIFY_TOKEN') || '';
    if (!phoneNumberId || !accessToken || !appSecret || !verifyToken) throw new BadRequestException('WhatsApp phone number id, access token, Meta app secret, and webhook verification token are required');
    const graphApiUrl = (dto.graphApiUrl || this.config.get<string>('WHATSAPP_GRAPH_API_URL') || 'https://graph.facebook.com').replace(/\/$/, '');
    let graphUrl: URL; try { graphUrl = new URL(graphApiUrl); } catch { throw new BadRequestException('WhatsApp Graph API base URL is invalid'); }
    if (graphUrl.protocol !== 'https:' || graphUrl.hostname !== 'graph.facebook.com' || (graphUrl.pathname !== '' && graphUrl.pathname !== '/')) throw new BadRequestException('WhatsApp Graph API must use the official HTTPS graph.facebook.com endpoint');
    const apiVersion = (dto.apiVersion || this.config.get<string>('WHATSAPP_GRAPH_API_VERSION') || 'v25.0').trim();
    if (!/^v\d+\.\d+$/.test(apiVersion)) throw new BadRequestException('WhatsApp Graph API version must use the vX.Y format');
    const businessAccountId = dto.businessAccountId?.trim() || this.config.get<string>('WHATSAPP_BUSINESS_ACCOUNT_ID')?.trim() || null;
    const metaAppId = dto.metaAppId?.trim() || this.config.get<string>('META_APP_ID')?.trim() || null;
    const metaBusinessId = dto.metaBusinessId?.trim() || this.config.get<string>('META_BUSINESS_ID')?.trim() || null;
    const config = await this.prisma.whatsAppConfig.upsert({
      where: { organisationId: user.organisationId },
      update: { phoneNumberId, businessAccountId, metaAppId, metaBusinessId, graphApiUrl, apiVersion, accessTokenEncrypted: this.secrets.encrypt(accessToken), appSecretEncrypted: this.secrets.encrypt(appSecret), verifyTokenEncrypted: this.secrets.encrypt(verifyToken), enabled: dto.enabled ?? this.config.get<string>('WHATSAPP_ENABLED') === 'true', configuredById: user.userId },
      create: { organisationId: user.organisationId, configuredById: user.userId, phoneNumberId, businessAccountId, metaAppId, metaBusinessId, graphApiUrl, apiVersion, accessTokenEncrypted: this.secrets.encrypt(accessToken), appSecretEncrypted: this.secrets.encrypt(appSecret), verifyTokenEncrypted: this.secrets.encrypt(verifyToken), enabled: dto.enabled ?? this.config.get<string>('WHATSAPP_ENABLED') === 'true' },
      select: { id: true, phoneNumberId: true, businessAccountId: true, metaAppId: true, metaBusinessId: true, graphApiUrl: true, enabled: true, apiVersion: true, updatedAt: true },
    });
    return config;
  }

  async verify(mode?: string, token?: string, challenge?: string) {
    const configs = await this.prisma.whatsAppConfig.findMany({ where: { enabled: true }, select: { verifyTokenEncrypted: true } });
    for (const config of configs) {
      const result = assertWebhookVerification(mode, token, this.secrets.decrypt(config.verifyTokenEncrypted), challenge);
      if (result) return result;
    }
    throw new UnauthorizedException('WhatsApp webhook verification failed');
  }

  async ingest(body: any, rawBody: Buffer | undefined, signature: string | undefined) {
    const messages: any[] = [];
    const statuses: any[] = [];
    for (const entry of Array.isArray(body?.entry) ? body.entry : []) for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      for (const message of Array.isArray(change?.value?.messages) ? change.value.messages : []) messages.push({ message, phoneNumberId: change?.value?.metadata?.phone_number_id });
      for (const status of Array.isArray(change?.value?.statuses) ? change.value.statuses : []) statuses.push({ status, phoneNumberId: change?.value?.metadata?.phone_number_id });
    }
    for (const item of [...messages, ...statuses]) {
      const phoneNumberId = item.phoneNumberId;
      if (typeof phoneNumberId !== 'string' || !rawBody) continue;
      const cfg = await this.prisma.whatsAppConfig.findFirst({ where: { phoneNumberId, enabled: true } });
      if (!cfg || !verifyMetaSignature(rawBody, signature, this.secrets.decrypt(cfg.appSecretEncrypted))) throw new UnauthorizedException('Invalid WhatsApp webhook signature');
      if (item.message) await this.persistInbound(cfg.organisationId, item.message);
      else await this.persistStatus(cfg.organisationId, item.status);
    }
    return { accepted: true, messages: messages.length, statuses: statuses.length };
  }

  private async persistInbound(organisationId: string, message: any) {
    const providerMessageId = typeof message?.id === 'string' ? message.id : '';
    const waId = typeof message?.from === 'string' ? normalizeWhatsAppPhone(message.from) : '';
    if (!providerMessageId || !waId) throw new BadRequestException('Inbound message lacks an id or sender');
    try {
      const job = await this.prisma.$transaction(async tx => {
        const contact = await tx.whatsAppContact.upsert({ where: { organisationId_waId: { organisationId, waId } }, update: { lastInboundAt: new Date() }, create: { organisationId, waId, lastInboundAt: new Date() } });
        const body = typeof message.text?.body === 'string' ? message.text.body : typeof message.interactive?.button_reply?.title === 'string' ? message.interactive.button_reply.title : typeof message.interactive?.list_reply?.title === 'string' ? message.interactive.list_reply.title : typeof message.button?.text === 'string' ? message.button.text : null;
        const created = await tx.whatsAppMessage.create({ data: { organisationId, contactId: contact.id, providerMessageId, direction: 'INBOUND', messageType: String(message.type ?? 'UNKNOWN').toUpperCase(), body: body?.slice(0, 10000) ?? null, payload: message, status: 'RECEIVED' } });
        return tx.processingJob.create({ data: { organisationId, kind: 'WHATSAPP_MESSAGE', idempotencyKey: `wa:${created.id}`, payload: { messageId: created.id }, status: 'PENDING' } });
      }, { isolationLevel: 'Serializable' });
      await this.queue.dispatch(job.id, job.kind, organisationId);
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2002') return;
      throw error;
    }
  }

  private async persistStatus(organisationId: string, status: any) {
    if (typeof status?.id !== 'string' || typeof status?.status !== 'string') return;
    await this.prisma.whatsAppMessage.updateMany({ where: { organisationId, providerMessageId: status.id, direction: 'OUTBOUND' }, data: { status: status.status.toUpperCase(), ...(status.errors ? { failureReason: JSON.stringify(status.errors).slice(0, 1000) } : {}) } });
  }

  async send(organisationId: string, contactId: string, body: string, templateName?: string) {
    const [config, contact] = await Promise.all([
      this.prisma.whatsAppConfig.findFirst({ where: { organisationId, enabled: true } }),
      this.prisma.whatsAppContact.findFirst({ where: { id: contactId, organisationId } }),
    ]);
    if (!config || !contact) throw new BadRequestException('WhatsApp is not configured or the contact was not found');
    if (contact.optedOutAt || !contact.consentAt) throw new BadRequestException('Customer has not consented to WhatsApp messaging');
    if (!canSendFreeform(contact.lastInboundAt) && !templateName) throw new BadRequestException('Outside the customer care window, an approved template is required');
    const token = this.secrets.decrypt(config.accessTokenEncrypted);
    const url = `${config.graphApiUrl}/${encodeURIComponent(config.apiVersion)}/${encodeURIComponent(config.phoneNumberId)}/messages`;
    const message = templateName
      ? { messaging_product: 'whatsapp', to: contact.waId, type: 'template', template: { name: templateName, language: { code: 'en' } } }
      : { messaging_product: 'whatsapp', to: contact.waId, type: 'text', text: { body: body.slice(0, 4096) } };
    const response = await fetch(url, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(message), signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`WhatsApp provider returned HTTP ${response.status}`);
    const result: any = await response.json();
    const providerMessageId = result?.messages?.[0]?.id;
    if (typeof providerMessageId !== 'string') throw new Error('WhatsApp provider returned no message id');
    return this.prisma.whatsAppMessage.create({ data: { organisationId, contactId, providerMessageId, direction: 'OUTBOUND', messageType: templateName ? 'TEMPLATE' : 'TEXT', body: templateName ? null : body.slice(0, 4096), payload: message, status: 'SENT' } });
  }
}

@Controller('integrations/whatsapp')
export class WhatsAppWebhookController {
  constructor(private readonly service: WhatsAppAutomationService, private readonly agent: WhatsAppAgentService) {}

  @Get('webhook')
  async verify(@Query('hub.mode') mode: string, @Query('hub.verify_token') token: string, @Query('hub.challenge') challenge: string, @Res() res: Response) {
    return res.status(200).send(await this.service.verify(mode, token, challenge));
  }

  @Post('webhook')
  receive(@Body() body: unknown, @Req() req: Request & { rawBody?: Buffer }) {
    return this.service.ingest(body, req.rawBody, req.header('x-hub-signature-256'));
  }

  @Post('payments/webhook/:integrationId')
  payment(@Param('integrationId') integrationId: string, @Req() req: Request & { rawBody?: Buffer }, @Headers('x-signature') signature: string | undefined) {
    return this.agent.applyPaymentWebhook(integrationId, req.rawBody, signature);
  }
}

@Controller('whatsapp')
@UseGuards(JwtAuthGuard)
export class WhatsAppAdminController {
  constructor(private readonly service: WhatsAppAutomationService) {}

  @Post('configuration')
@RequirePermissions('platform.integrations.manage')
  configure(@CurrentUser() user: AuthUser, @Body() dto: WhatsAppConfigDto) { return this.service.configure(user, dto); }

  @Post('send')
  @RequirePermissions('crm.manage')
  send(@CurrentUser() user: AuthUser, @Body() body: { contactId: string; text: string; templateName?: string }) {
    if (!user.organisationId || typeof body?.contactId !== 'string' || typeof body?.text !== 'string') throw new BadRequestException('contactId and text are required');
    return this.service.send(user.organisationId, body.contactId, body.text, body.templateName);
  }
}

@Module({ imports: [FinanceModule, SnippePaymentsModule, JwtModule.register({})], controllers: [WhatsAppWebhookController, WhatsAppAdminController, WhatsAppBusinessController], providers: [JwtAuthGuard, WhatsAppAutomationService, WhatsAppAgentService], exports: [WhatsAppAutomationService, WhatsAppAgentService] })
export class WhatsAppAutomationModule {}
