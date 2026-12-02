import { BadRequestException, Body, Controller, Injectable, Module, Post, UseGuards } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AiClientService, ProductRequirementExtraction } from '../../common/ai/ai-client.service';
import { AuditService } from '../../common/audit/audit.service';
import { AiUsageService } from '../../common/ai/ai-usage.service';
import { parseAiCostMinor } from '../../common/ai/usage.rules';
import { AuthUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { parseMinorAmount } from '../../common/finance/minor-amount';

export class ProductSourcingDto { @IsOptional() @IsString() @MinLength(5) text?: string; @IsOptional() @IsString() @MaxLength(35_000_000) imageBase64?: string; @IsOptional() @IsIn(['image/jpeg', 'image/png']) imageContentType?: 'image/jpeg' | 'image/png'; }
export function validateProductSourcingInput(dto: ProductSourcingDto) { if (!dto.text && !dto.imageBase64) throw new BadRequestException('Product text or image is required'); if (dto.imageBase64 && !dto.imageContentType) throw new BadRequestException('imageContentType is required with imageBase64'); }

function tokens(value: unknown): Set<string> {
  return new Set(String(value ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(token => token.length > 2));
}
function cosine(a: number[], b: number[]) { if (!a.length || a.length !== b.length) return 0; let dot = 0; let aa = 0; let bb = 0; for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; } return aa && bb ? dot / Math.sqrt(aa * bb) : 0; }
export function onlyVerifiedCatalogueProducts<T extends { supplierProducts: Array<{ supplier: { verificationStatus: string } }> }>(products: T[]) { return products.filter(product => product.supplierProducts.some(item => item.supplier.verificationStatus === 'VERIFIED')); }
export function parseAiMinor(raw: unknown) { if (raw === null || raw === undefined || raw === '') return undefined; try { return parseMinorAmount(String(raw), 'AI budget_minor'); } catch { return undefined; } }
export function requiredProductClarifications(extracted: Partial<ProductRequirementExtraction>) {
  const questions = Array.isArray(extracted.clarification_questions) ? extracted.clarification_questions.map(String).filter(Boolean) : [];
  if (!String(extracted.product_name ?? '').trim()) questions.push('What exact product name or model is required?');
  if (!String(extracted.category ?? '').trim()) questions.push('Which product category should be used for sourcing?');
  if (!String(extracted.quantity ?? '').trim()) questions.push('What quantity is required?');
  if (!extracted.specifications || typeof extracted.specifications !== 'object' || Object.keys(extracted.specifications).length === 0) questions.push('What specifications or quality requirements must the product meet?');
  if (extracted.budget_minor === null || extracted.budget_minor === undefined || extracted.budget_minor === '') questions.push('What is the maximum budget in minor currency units?');
  if (!String(extracted.currency ?? '').trim()) questions.push('Which currency applies to the budget?');
  if (!extracted.delivery_requirements || typeof extracted.delivery_requirements !== 'object' || Object.keys(extracted.delivery_requirements).length === 0) questions.push('What delivery destination and deadline are required?');
  return [...new Set(questions)];
}

@Injectable()
export class SourcingIntelligenceService {
  constructor(private readonly prisma: PrismaService, private readonly ai: AiClientService, private readonly audit: AuditService, private readonly usage: AiUsageService) {}

  async extractAndRank(user: AuthUser, dto: ProductSourcingDto) {
    validateProductSourcingInput(dto);
    await this.usage.assertAllowed(user.organisationId!, 'product_sourcing_extraction');
    const sourceText = dto.text ?? '[image product sourcing request]';
    const requirement = await this.prisma.$transaction(async tx => { const created = await tx.productRequirement.create({ data: { organisationId: user.organisationId!, requestedById: user.userId, sourceText } }); await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'sourcing.requirement_created', resourceType: 'ProductRequirement', resourceId: created.id, metadata: { hasImage: Boolean(dto.imageBase64), sourceTextLength: sourceText.length } }, tx); return created; });
    const startedAt = Date.now();
    let extracted;
    try {
      extracted = await this.ai.extractProductRequirement(sourceText, { organisationId: user.organisationId!, feature: 'product_sourcing_extraction' }, dto.imageBase64 && dto.imageContentType ? { contentType: dto.imageContentType, contentBase64: dto.imageBase64 } : undefined);
    } catch (error) {
      await this.prisma.aiUsageRecord.create({ data: { organisationId: user.organisationId!, userId: user.userId, feature: 'product_sourcing_extraction', provider: 'ai-service', model: 'unknown', status: 'FAILED', durationMs: Date.now() - startedAt, error: error instanceof Error ? error.message : 'AI provider unavailable' } });
      await this.prisma.$transaction(async tx => { await tx.productRequirement.update({ where: { id: requirement.id }, data: { extractionStatus: 'PROVIDER_UNAVAILABLE', clarificationQuestions: ['AI extraction is unavailable. Provide product name, category, quantity, specifications, budget, currency and delivery requirements manually.'] } }); await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'sourcing.extraction_failed', resourceType: 'ProductRequirement', resourceId: requirement.id, metadata: { status: 'PROVIDER_UNAVAILABLE' } }, tx); });
      return { requirementId: requirement.id, processingStatus: 'provider_unavailable', recommendations: [], sourceReferences: [], error: error instanceof Error ? error.message : 'AI provider unavailable' };
    }
    await this.prisma.aiUsageRecord.create({ data: { organisationId: user.organisationId!, userId: user.userId, feature: 'product_sourcing_extraction', provider: extracted.provider ?? 'unknown', model: extracted.model ?? 'unknown', status: extracted.processing_status === 'extracted' ? 'SUCCEEDED' : 'MANUAL_REVIEW', inputTokens: extracted.usage?.prompt_tokens, outputTokens: extracted.usage?.completion_tokens, estimatedCostMinor: parseAiCostMinor(extracted.usage?.estimated_cost_minor), providerCostMinor: parseAiCostMinor(extracted.usage?.provider_cost_minor), durationMs: Date.now() - startedAt } });
    const budgetMinor = parseAiMinor(extracted.budget_minor);
    const extractedCurrency = typeof extracted.currency === 'string' && /^[A-Za-z]{3}$/.test(extracted.currency.trim()) ? extracted.currency.trim().toUpperCase() : undefined;
    const clarificationQuestions = requiredProductClarifications(extracted);
    if (extracted.budget_minor !== null && extracted.budget_minor !== undefined && budgetMinor === undefined) clarificationQuestions.push('Please confirm the budget as a non-negative integer amount in minor currency units.');
    if (extracted.currency !== null && extracted.currency !== undefined && !extractedCurrency) clarificationQuestions.push('Please confirm the budget currency as a three-letter ISO currency code.');
    const updated = await this.prisma.$transaction(async tx => { const saved = await tx.productRequirement.update({ where: { id: requirement.id }, data: { productName: extracted.product_name, category: extracted.category, quantity: extracted.quantity ?? undefined, specifications: extracted.specifications as Prisma.InputJsonValue, dimensions: extracted.dimensions as Prisma.InputJsonValue, material: extracted.material, budgetMinor, currency: extractedCurrency, deliveryRequirements: extracted.delivery_requirements as Prisma.InputJsonValue, clarificationQuestions: clarificationQuestions as Prisma.InputJsonValue, extractionStatus: extracted.processing_status.toUpperCase() } }); await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'sourcing.extraction_completed', resourceType: 'ProductRequirement', resourceId: requirement.id, metadata: { processingStatus: extracted.processing_status, provider: extracted.provider ?? 'unknown', model: extracted.model ?? 'unknown', clarificationCount: clarificationQuestions.length } }, tx); return saved; });
    if (extracted.processing_status !== 'extracted') return { requirementId: updated.id, processingStatus: extracted.processing_status, clarificationQuestions: extracted.clarification_questions, recommendations: [], sourceReferences: [] };
    const requestedTokens = tokens([extracted.product_name, extracted.category, extracted.material, JSON.stringify(extracted.specifications), JSON.stringify(extracted.dimensions)].join(' '));
    const products = await this.prisma.product.findMany({ where: { organisationId: user.organisationId!, ...(extracted.category ? { category: { contains: extracted.category, mode: 'insensitive' } } : {}) }, include: { supplierProducts: { where: { supplier: { verificationStatus: 'VERIFIED' } }, include: { supplier: true } } }, take: 500 });
    const eligibleProducts = onlyVerifiedCatalogueProducts(products);
    const semanticScores = new Map<string, number>(); const embeddingStartedAt = Date.now();
    await this.usage.assertAllowed(user.organisationId!, 'product_catalogue_search');
    try {
      const embedded = await this.ai.embed([`${extracted.product_name ?? ''} ${extracted.category ?? ''} ${extracted.material ?? ''} ${JSON.stringify(extracted.specifications)} ${JSON.stringify(extracted.dimensions)}`, ...eligibleProducts.map(product => `${product.name} ${product.category ?? ''} ${JSON.stringify(product.specifications)}`)], { organisationId: user.organisationId!, feature: 'product_catalogue_search' });
      const queryEmbedding = embedded.embeddings[0]; eligibleProducts.forEach((product, index) => { const embedding = embedded.embeddings[index + 1]; if (embedding) semanticScores.set(product.id, cosine(queryEmbedding, embedding)); });
      await this.prisma.aiUsageRecord.create({ data: { organisationId: user.organisationId!, userId: user.userId, feature: 'product_catalogue_search', provider: embedded.provider ?? 'unknown', model: embedded.model ?? 'unknown', status: embedded.processing_status, inputTokens: embedded.usage?.prompt_tokens, outputTokens: embedded.usage?.completion_tokens, estimatedCostMinor: parseAiCostMinor(embedded.usage?.estimated_cost_minor), providerCostMinor: parseAiCostMinor(embedded.usage?.provider_cost_minor), durationMs: Date.now() - embeddingStartedAt } });
    } catch (error) { try { await this.prisma.aiUsageRecord.create({ data: { organisationId: user.organisationId!, userId: user.userId, feature: 'product_catalogue_search', provider: 'ai-service', model: 'unknown', status: 'provider_unavailable', durationMs: Date.now() - embeddingStartedAt, error: error instanceof Error ? error.message : 'Catalogue embedding unavailable' } }); } catch { /* telemetry must not hide lexical fallback */ } }
    const ranked = eligibleProducts.map(product => {
      const productTokens = tokens([product.name, product.category, JSON.stringify(product.specifications)].join(' '));
      const overlap = [...requestedTokens].filter(token => productTokens.has(token)).length;
      const relevance = requestedTokens.size ? overlap / requestedTokens.size : 0;
      const verifiedSuppliers = product.supplierProducts.filter(item => item.supplier.verificationStatus === 'VERIFIED');
      const verification = verifiedSuppliers.length ? 0.2 : 0;
      const prices = product.supplierProducts.filter(item => !extractedCurrency || item.currency?.toUpperCase() === extractedCurrency).map(item => item.unitPriceMinor).filter((price): price is bigint => price !== null);
      const budget = budgetMinor ?? null;
      const priceFit = budget && extractedCurrency && prices.length ? (prices.some(price => price <= budget) ? 0.2 : 0) : 0;
      const semanticScore = semanticScores.get(product.id) ?? 0;
      const score = Math.min(1, semanticScore * 0.45 + relevance * 0.35 + verification + priceFit);
      return { product, score, explanation: { semanticScore, relevance, verification, priceFit, verifiedSupplierCount: verifiedSuppliers.length, matchedTerms: [...requestedTokens].filter(token => productTokens.has(token)) } };
    }).filter(item => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 20);
    await this.prisma.$transaction(async tx => {
      for (const match of ranked) await tx.productRequirementMatch.upsert({ where: { requirementId_productId: { requirementId: updated.id, productId: match.product.id } }, update: { score: match.score, explanation: match.explanation }, create: { requirementId: updated.id, productId: match.product.id, score: match.score, explanation: match.explanation } });
      await this.audit.record({ organisationId: user.organisationId, actorId: user.userId, action: 'sourcing.ai_ranked', resourceType: 'ProductRequirement', resourceId: updated.id, metadata: { resultCount: ranked.length, provider: extracted.provider ?? 'unknown', model: extracted.model ?? 'unknown' } }, tx);
    });
    return { requirementId: updated.id, processingStatus: extracted.processing_status, clarificationQuestions, recommendations: ranked.map(item => ({ productId: item.product.id, productName: item.product.name, category: item.product.category, score: item.score, explanation: item.explanation, suppliers: item.product.supplierProducts.map(supplierProduct => ({ supplierId: supplierProduct.supplierId, supplierName: supplierProduct.supplier.legalName, verificationStatus: supplierProduct.supplier.verificationStatus, unitPriceMinor: supplierProduct.unitPriceMinor === null ? null : supplierProduct.unitPriceMinor.toString(), currency: supplierProduct.currency })) })), sourceReferences: ranked.map(item => ({ type: 'Product', id: item.product.id })) };
  }
}

@Controller('ai/product-sourcing') @UseGuards(JwtAuthGuard)
class SourcingIntelligenceController { constructor(private readonly service: SourcingIntelligenceService) {} @Post('recommendations') @RequirePermissions('ai.sourcing.use') recommend(@CurrentUser() user: AuthUser, @Body() dto: ProductSourcingDto) { return this.service.extractAndRank(user, dto); } }

@Module({ imports: [JwtModule.register({})], controllers: [SourcingIntelligenceController], providers: [SourcingIntelligenceService, JwtAuthGuard] })
export class SourcingIntelligenceModule {}
