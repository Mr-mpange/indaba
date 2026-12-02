import { ConnectedSocket, MessageBody, OnGatewayConnection, OnGatewayDisconnect, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { AuthUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { OutboxService } from '../../common/outbox/outbox.service';
import { Server, WebSocket } from 'ws';
import { parse } from 'url';
import { normalizeMessageType } from './messaging.rules';

type MessagingClient = WebSocket & { mtcUser?: AuthUser; conversations?: Set<string> };
type GatewayMessage = { body?: string; language?: string; messageType?: string; attachments?: string };
export function messageDocumentAccessWhere(userId: string) { return { OR: [{ restricted: false }, { restricted: true, accessGrants: { some: { userId, permission: { in: ['READ', 'WRITE', 'ADMIN'] } } } }] }; }

@WebSocketGateway({ path: '/api/v1/ws', transports: ['websocket'] })
export class MessagingGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server!: Server;
  constructor(private readonly jwt: JwtService, private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly outbox: OutboxService) {}

  async handleConnection(client: MessagingClient, request: { url?: string; headers?: Record<string, string | string[] | undefined> }) {
    try {
      const queryToken = parse(request.url ?? '', true).query.access_token;
      const header = request.headers?.authorization;
      const token = typeof queryToken === 'string' ? queryToken : typeof header === 'string' ? header.replace(/^Bearer\s+/i, '') : undefined;
      if (!token) throw new Error('Authentication required');
      const payload = this.jwt.verify<AuthUser>(token, { secret: process.env.JWT_ACCESS_SECRET });
      const session = await this.prisma.session.findFirst({ where: { id: payload.sessionId, userId: payload.userId, organisationId: payload.organisationId, revokedAt: null, user: { status: 'ACTIVE' } }, include: { user: { include: { memberships: { where: { organisationId: payload.organisationId, status: 'ACTIVE' }, include: { role: true } } } } } });
      const membership = session?.user.memberships[0];
      if (!session || !membership || (!membership.role.permissions.includes('*') && !membership.role.permissions.includes('messaging.use'))) throw new Error('Messaging permission is required');
      client.mtcUser = { ...payload, permissions: membership.role.permissions };
      client.conversations = new Set();
    } catch {
      client.close(1008, 'Authentication or messaging permission failed');
    }
  }

  handleDisconnect(client: MessagingClient) { client.conversations?.clear(); }

  @SubscribeMessage('conversation.join')
  async join(@ConnectedSocket() client: MessagingClient, @MessageBody() body: { conversationId?: string }) {
    const user = this.requireUser(client); const conversationId = body?.conversationId?.trim();
    if (!conversationId) return this.error('conversationId is required');
    const conversation = await this.prisma.conversation.findFirst({ where: { id: conversationId, organisationId: user.organisationId!, members: { some: { userId: user.userId } } }, select: { id: true } });
    if (!conversation) return this.error('Conversation is not accessible');
    client.conversations!.add(conversation.id);
    return { event: 'conversation.joined', data: { conversationId: conversation.id } };
  }

  @SubscribeMessage('conversation.send')
  async send(@ConnectedSocket() client: MessagingClient, @MessageBody() body: { conversationId?: string; message?: GatewayMessage }) {
    const user = this.requireUser(client); const conversationId = body?.conversationId?.trim(); const input = body?.message;
    if (!conversationId || !client.conversations?.has(conversationId)) return this.error('Join the accessible conversation before sending');
    if (!input || typeof input.body !== 'string' || input.body.trim().length < 1) return this.error('message.body is required');
    if (input.body.length > 10_000) return this.error('message.body exceeds the maximum length');
    let message; try { message = await this.createMessage(user, conversationId, input); } catch (error) { return this.error(error instanceof Error ? error.message : 'Message could not be created'); }
    this.broadcast(conversationId, { event: 'conversation.message', data: message });
    return { event: 'conversation.sent', data: { messageId: message.id, conversationId } };
  }

  @SubscribeMessage('message.read')
  async read(@ConnectedSocket() client: MessagingClient, @MessageBody() body: { messageId?: string }) {
    const user = this.requireUser(client); if (!body?.messageId) return this.error('messageId is required');
    const result = await this.markRead(user, body.messageId);
    this.broadcast(result.conversationId, { event: 'message.read', data: result });
    return { event: 'message.read.confirmed', data: result };
  }

  private requireUser(client: MessagingClient) { if (!client.mtcUser) throw new Error('WebSocket is not authenticated'); return client.mtcUser; }
  private error(message: string) { return { event: 'error', data: { message } }; }
  private broadcast(conversationId: string, payload: unknown) { if (!conversationId || !this.server) return; for (const peer of this.server.clients as Set<MessagingClient>) if (peer.readyState === 1 && peer.conversations?.has(conversationId)) peer.send(JSON.stringify(payload)); }
  private async createMessage(user: AuthUser, conversationId: string, input: GatewayMessage) {
    return this.prisma.$transaction(async tx => {
      const conversation = await tx.conversation.findFirstOrThrow({ where: { id: conversationId, organisationId: user.organisationId!, members: { some: { userId: user.userId } } } });
      let attachments: unknown; try { attachments = input.attachments ? JSON.parse(input.attachments) : undefined; } catch { throw new Error('Message attachments must be valid JSON'); }
      if (attachments !== undefined && (!Array.isArray(attachments) || attachments.some(item => !item || typeof item !== 'object' || Array.isArray(item) || typeof (item as any).documentId !== 'string'))) throw new Error('Message attachments must be an array of document references');
      const documentIds = attachments ? [...new Set((attachments as Array<Record<string, unknown>>).map(item => item.documentId as string))] : [];
      if (documentIds.length) {
        const documents = await tx.document.findMany({ where: { organisationId: user.organisationId!, id: { in: documentIds }, ...messageDocumentAccessWhere(user.userId) }, select: { id: true, retentionUntil: true } });
        if (documents.length !== documentIds.length || documents.some(document => document.retentionUntil && document.retentionUntil <= new Date())) throw new Error('One or more message attachments are inaccessible or expired');
      }
      const message = await tx.message.create({ data: { conversationId: conversation.id, senderId: user.userId, role: 'USER', body: input.body!.trim(), messageType: normalizeMessageType(input.messageType), attachments: attachments as any, language: input.language ?? 'en' } });
      await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'message.created', resourceType: 'Message', resourceId: message.id, metadata: { conversationId, messageType: message.messageType, transport: 'websocket' } }, tx);
      await this.outbox.enqueue({ organisationId: user.organisationId, eventType: 'message.created', aggregateType: 'Message', aggregateId: message.id, payload: { conversationId, messageType: message.messageType, transport: 'websocket' } }, tx);
      return message;
    });
  }
  private async markRead(user: AuthUser, messageId: string) {
    return this.prisma.$transaction(async tx => {
      const message = await tx.message.findFirstOrThrow({ where: { id: messageId, conversation: { organisationId: user.organisationId!, members: { some: { userId: user.userId } } } } });
      const receipt = await tx.messageReadReceipt.upsert({ where: { messageId_userId: { messageId, userId: user.userId } }, update: { readAt: new Date() }, create: { messageId, userId: user.userId } });
      const memberCount = await tx.conversationMember.count({ where: { conversationId: message.conversationId } });
      const readCount = await tx.messageReadReceipt.count({ where: { messageId } });
      const deliveryStatus = memberCount > 0 && readCount >= memberCount ? 'READ' : 'DELIVERED';
      await tx.message.update({ where: { id: messageId }, data: { deliveryStatus, ...(deliveryStatus === 'READ' ? { readAt: new Date() } : {}) } });
      await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'message.read', resourceType: 'Message', resourceId: messageId, metadata: { conversationId: message.conversationId, readerId: user.userId, memberCount, readCount, deliveryStatus, transport: 'websocket' } }, tx);
      return { messageId, conversationId: message.conversationId, userId: user.userId, readAt: receipt.readAt, deliveryStatus };
    });
  }
}
