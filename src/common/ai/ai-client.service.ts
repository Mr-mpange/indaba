import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { assertSafeProviderUrl, providerSupportsFeature } from '../../modules/ai-admin/ai-admin.module';
import { PrismaService } from '../prisma/prisma.service';
import { SecretBoxService } from '../security/secret-box.service';

export type ReceiptExtraction = { document_id: string; fields: Record<string, { value: string | null; confidence: number }>; warnings: string[]; manipulation_signals: string[]; authoritative_verification: false; processing_status: 'extracted' | 'provider_unavailable' | 'manual_review_required'; sha256?: string; perceptual_hash?: string; provider?: string; model?: string; usage?: AiTokenUsage };
export type ProductRequirementExtraction = { product_name: string | null; category: string | null; quantity: string | null; specifications: Record<string, unknown>; dimensions: Record<string, unknown>; material: string | null; budget_minor: string | null; currency: string | null; delivery_requirements: Record<string, unknown>; clarification_questions: string[]; processing_status: 'extracted' | 'provider_unavailable' | 'manual_review_required'; provider?: string; model?: string; usage?: AiTokenUsage };
export type DocumentExtraction = { document_id: string; text: string; fields: Record<string, unknown>; warnings: string[]; processing_status: 'extracted' | 'provider_unavailable' | 'manual_review_required'; provider?: string; model?: string; usage?: AiTokenUsage };
export type AiTokenUsage = { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number; estimated_cost_minor?: string | number; provider_cost_minor?: string | number };
export type CopilotResponse = { answer: string | null; error?: string; processing_status: 'answered' | 'provider_unavailable' | 'manual_review_required'; provider?: string; model?: string; usage?: AiTokenUsage };
export type CopilotStreamEvent = { type: 'start' | 'delta' | 'complete' | 'error'; delta?: string; provider?: string; model?: string; usage?: AiTokenUsage; processing_status?: CopilotResponse['processing_status']; error?: string };
export type TranslationResponse = { translation: string | null; processing_status: 'translated' | 'provider_unavailable' | 'manual_review_required'; provider?: string; model?: string; usage?: AiTokenUsage };
export type TranscriptionResponse = { text: string | null; processing_status: 'transcribed' | 'provider_unavailable' | 'manual_review_required'; provider?: string; model?: string; usage?: AiTokenUsage };
export type ConversationIntelligence = { summary: string | null; commercial_terms: Record<string, unknown>; action_items: string[]; risks: string[]; processing_status: 'analyzed' | 'provider_unavailable' | 'manual_review_required'; provider?: string; model?: string; usage?: AiTokenUsage };
export type EmbeddingResponse = { embeddings: number[][]; processing_status: 'embedded' | 'provider_unavailable'; provider?: string; model?: string; usage?: AiTokenUsage };
export type AgentMessage = { role: 'system' | 'user' | 'assistant' | 'tool'; content?: string | null; tool_call_id?: string; tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }> };
export type AgentTurnResponse = { processing_status: 'completed' | 'tool_calls' | 'provider_unavailable'; message?: AgentMessage; provider?: string; model?: string; usage?: AiTokenUsage; error?: string };
export type AiRequestContext = { organisationId?: string; feature?: string };
@Injectable()
export class AiClientService {
  constructor(private readonly config: ConfigService, private readonly prisma?: PrismaService, private readonly secrets?: SecretBoxService) {}
  private async providerHeaders(token: string | undefined, context?: AiRequestContext) {
    let model: string | undefined; let providerKind: string | undefined; let providerName: string | undefined; let providerUrl: string | undefined; let providerToken: string | undefined;
    if (context?.organisationId && context.feature && this.prisma) {
      const assignment = await this.prisma.aiFeatureAssignment.findFirst({ where: { organisationId: context.organisationId, feature: context.feature, enabled: true, provider: { status: { in: ['CONFIGURED', 'CONNECTED'] } } }, select: { model: true, provider: { select: { providerType: true, name: true, baseUrl: true, apiKeyEncrypted: true, capabilities: true } } } });
      if (!assignment) throw new ServiceUnavailableException(`No active AI provider assignment for ${context.feature}`);
      if (!providerSupportsFeature(assignment.provider.capabilities, context.feature)) throw new ServiceUnavailableException(`Assigned AI provider does not support ${context.feature}`);
      model = assignment?.model?.trim() || undefined;
      providerKind = assignment?.provider?.providerType?.trim() || undefined;
      providerName = assignment?.provider?.name?.trim() || undefined;
      providerUrl = assignment?.provider?.baseUrl?.trim() || undefined;
      if (assignment?.provider?.apiKeyEncrypted && this.secrets) providerToken = this.secrets.decrypt(assignment.provider.apiKeyEncrypted);
    }
    return { 'content-type': 'application/json', ...(token ? { 'x-ai-service-token': token } : {}), ...(model ? { 'x-ai-model': model } : {}), ...(providerKind ? { 'x-ai-provider-kind': providerKind } : {}), ...(providerName ? { 'x-ai-provider-name': providerName } : {}), ...(providerUrl ? { 'x-ai-provider-url': providerUrl } : {}), ...(providerToken ? { 'x-ai-provider-token': providerToken } : {}) };
  }
  private serviceBase() { const base = this.config.get<string>('AI_SERVICE_URL') ?? 'http://127.0.0.1:8000'; assertSafeProviderUrl(base); const url = new URL(base); if (url.hostname === 'localhost') url.hostname = '127.0.0.1'; return url.toString().replace(/\/$/, ''); }
  async extractReceipt(input: { documentId: string; objectKey: string; contentType: string; bytes: Buffer }, context?: AiRequestContext): Promise<ReceiptExtraction> {
    const base = this.serviceBase();
    const token = this.config.get<string>('AI_SERVICE_TOKEN');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60_000);
    try {
      const response = await fetch(`${base}/v1/receipt-extraction`, { method: 'POST', signal: controller.signal, headers: await this.providerHeaders(token, context), body: JSON.stringify({ document_id: input.documentId, object_key: input.objectKey, content_type: input.contentType, content_base64: input.bytes.toString('base64'), language_hints: ['eng', 'swa', 'chi_sim'] }) });
      if (!response.ok) throw new ServiceUnavailableException(`AI service returned ${response.status}`);
      return await response.json() as ReceiptExtraction;
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      throw new ServiceUnavailableException('AI service is unavailable');
    } finally { clearTimeout(timeout); }
  }

  async extractProductRequirement(text: string, context?: AiRequestContext, image?: { contentType: 'image/jpeg' | 'image/png'; contentBase64: string }): Promise<ProductRequirementExtraction> {
    const base = this.serviceBase();
    const token = this.config.get<string>('AI_SERVICE_TOKEN');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    try {
      const response = await fetch(`${base}/v1/product-requirements`, { method: 'POST', signal: controller.signal, headers: await this.providerHeaders(token, context), body: JSON.stringify({ text, ...(image ? { content_type: image.contentType, content_base64: image.contentBase64 } : {}) }) });
      if (!response.ok) throw new ServiceUnavailableException(`AI service returned ${response.status}`);
      return await response.json() as ProductRequirementExtraction;
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      throw new ServiceUnavailableException('AI product requirement service is unavailable');
    } finally { clearTimeout(timeout); }
  }

  async extractDocument(input: { documentId: string; objectKey: string; contentType: string; bytes: Buffer }, context?: AiRequestContext): Promise<DocumentExtraction> {
    const base = this.serviceBase(); const token = this.config.get<string>('AI_SERVICE_TOKEN'); const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 60_000);
    try { const response = await fetch(`${base}/v1/document-extraction`, { method: 'POST', signal: controller.signal, headers: await this.providerHeaders(token, context), body: JSON.stringify({ document_id: input.documentId, object_key: input.objectKey, content_type: input.contentType, content_base64: input.bytes.toString('base64') }) }); if (!response.ok) throw new ServiceUnavailableException(`AI service returned ${response.status}`); return await response.json() as DocumentExtraction; } catch (error) { if (error instanceof ServiceUnavailableException) throw error; throw new ServiceUnavailableException('AI document extraction is unavailable'); } finally { clearTimeout(timeout); }
  }

  async askCopilot(question: string, context: unknown, aiContext?: AiRequestContext): Promise<CopilotResponse> {
    const base = this.serviceBase();
    const token = this.config.get<string>('AI_SERVICE_TOKEN');
    const headers = await this.providerHeaders(token, aiContext);
    const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 120_000);
    try { const response = await fetch(`${base}/v1/copilot`, { method: 'POST', signal: controller.signal, headers, body: JSON.stringify({ question, context }) }); if (!response.ok) throw new ServiceUnavailableException(`AI service returned ${response.status}`); return await response.json() as CopilotResponse; } catch (error) { if (error instanceof ServiceUnavailableException) throw error; const causeCode = (error as Error & { cause?: { code?: string } }).cause?.code; const detail = (error as Error).name === 'AbortError' ? 'request timed out' : `connection failed${causeCode ? ` (${causeCode})` : ''}`; throw new ServiceUnavailableException(`AI service ${detail}. Check AI_SERVICE_URL and ensure the Nest API can reach it.`); } finally { clearTimeout(timeout); }
  }

  async agentTurn(messages: AgentMessage[], tools: Array<Record<string, unknown>>, aiContext: AiRequestContext): Promise<AgentTurnResponse> {
    const base = this.serviceBase(); const token = this.config.get<string>('AI_SERVICE_TOKEN');
    const invoke = async (feature: string) => {
      const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 60_000);
      try {
        const headers = await this.providerHeaders(token, { ...aiContext, feature });
        const response = await fetch(`${base}/v1/agent/turn`, { method: 'POST', signal: controller.signal, headers, body: JSON.stringify({ messages, tools }) });
        if (!response.ok) throw new ServiceUnavailableException(`AI service returned ${response.status}`);
        return await response.json() as AgentTurnResponse;
      } finally { clearTimeout(timeout); }
    };
    try {
      const primary = await invoke(aiContext.feature ?? 'whatsapp_agent');
      if (primary.processing_status !== 'provider_unavailable') return primary;
      const fallback = await invoke('whatsapp_agent_fallback').catch(() => null);
      return fallback?.processing_status !== 'provider_unavailable' && fallback ? fallback : primary;
    } catch (error) {
      const fallback = await invoke('whatsapp_agent_fallback').catch(() => null);
      if (fallback && fallback.processing_status !== 'provider_unavailable') return fallback;
      if (error instanceof ServiceUnavailableException) throw error;
      throw new ServiceUnavailableException((error as Error).name === 'AbortError' ? 'AI agent inference timed out' : 'AI agent inference is unavailable');
    }
  }

  async *streamCopilot(question: string, context: unknown, aiContext?: AiRequestContext): AsyncGenerator<CopilotStreamEvent> {
    const base = this.serviceBase();
    const token = this.config.get<string>('AI_SERVICE_TOKEN');
    const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 120_000);
    try {
      const response = await fetch(`${base}/v1/copilot/stream`, { method: 'POST', signal: controller.signal, headers: await this.providerHeaders(token, aiContext), body: JSON.stringify({ question, context }) });
      if (!response.ok || !response.body) throw new ServiceUnavailableException(`AI service returned ${response.status}`);
      const reader = response.body.getReader(); const decoder = new TextDecoder(); let buffer = '';
      while (true) {
        const { value, done } = await reader.read(); if (done) break; buffer += decoder.decode(value, { stream: true });
        const events = buffer.split(/\n\n/); buffer = events.pop() ?? '';
        for (const event of events) for (const line of event.split('\n')) if (line.startsWith('data: ')) { try { yield JSON.parse(line.slice(6)) as CopilotStreamEvent; } catch { /* ignore malformed SSE frames */ } }
      }
      buffer += decoder.decode();
      for (const event of buffer.split(/\n\n/)) for (const line of event.split('\n')) if (line.startsWith('data: ')) { try { yield JSON.parse(line.slice(6)) as CopilotStreamEvent; } catch { /* ignore malformed SSE frames */ } }
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      throw new ServiceUnavailableException('AI Copilot streaming is unavailable');
    } finally { clearTimeout(timeout); }
  }

  async translate(text: string, sourceLanguage: string, targetLanguage: string, context?: AiRequestContext): Promise<TranslationResponse> {
    const base = this.serviceBase(); const token = this.config.get<string>('AI_SERVICE_TOKEN'); const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 30_000);
    try { const response = await fetch(`${base}/v1/translate`, { method: 'POST', signal: controller.signal, headers: await this.providerHeaders(token, context), body: JSON.stringify({ text, source_language: sourceLanguage, target_language: targetLanguage }) }); if (!response.ok) throw new ServiceUnavailableException(`AI service returned ${response.status}`); return await response.json() as TranslationResponse; } catch (error) { if (error instanceof ServiceUnavailableException) throw error; throw new ServiceUnavailableException('AI translation is unavailable'); } finally { clearTimeout(timeout); }
  }

  async transcribe(bytes: Buffer, contentType: string, context?: AiRequestContext): Promise<TranscriptionResponse> {
    const base = this.serviceBase(); const token = this.config.get<string>('AI_SERVICE_TOKEN'); const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 45_000);
    try { const response = await fetch(`${base}/v1/transcribe`, { method: 'POST', signal: controller.signal, headers: await this.providerHeaders(token, context), body: JSON.stringify({ content_type: contentType, content_base64: bytes.toString('base64') }) }); if (!response.ok) throw new ServiceUnavailableException(`AI service returned ${response.status}`); return await response.json() as TranscriptionResponse; } catch (error) { if (error instanceof ServiceUnavailableException) throw error; throw new ServiceUnavailableException('Speech transcription is unavailable'); } finally { clearTimeout(timeout); }
  }

  async analyzeConversation(messages: Array<{ id: string; role: string; body: string; createdAt: string }>, context?: AiRequestContext): Promise<ConversationIntelligence> {
    const base = this.serviceBase(); const token = this.config.get<string>('AI_SERVICE_TOKEN'); const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 45_000);
    try { const response = await fetch(`${base}/v1/conversation-intelligence`, { method: 'POST', signal: controller.signal, headers: await this.providerHeaders(token, context), body: JSON.stringify({ messages }) }); if (!response.ok) throw new ServiceUnavailableException(`AI service returned ${response.status}`); return await response.json() as ConversationIntelligence; } catch (error) { if (error instanceof ServiceUnavailableException) throw error; throw new ServiceUnavailableException('Conversation intelligence is unavailable'); } finally { clearTimeout(timeout); }
  }

  async embed(texts: string[], context?: AiRequestContext): Promise<EmbeddingResponse> {
    const base = this.serviceBase(); const token = this.config.get<string>('AI_SERVICE_TOKEN'); const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 45_000);
    try { const response = await fetch(`${base}/v1/embed`, { method: 'POST', signal: controller.signal, headers: await this.providerHeaders(token, context), body: JSON.stringify({ texts }) }); if (!response.ok) throw new ServiceUnavailableException(`AI service returned ${response.status}`); return await response.json() as EmbeddingResponse; } catch (error) { if (error instanceof ServiceUnavailableException) throw error; throw new ServiceUnavailableException('Embedding service is unavailable'); } finally { clearTimeout(timeout); }
  }
}
