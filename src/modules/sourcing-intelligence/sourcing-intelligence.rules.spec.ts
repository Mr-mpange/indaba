import { onlyVerifiedCatalogueProducts, parseAiMinor, ProductSourcingDto, requiredProductClarifications, SourcingIntelligenceService, validateProductSourcingInput } from './sourcing-intelligence.module';
import { validate } from 'class-validator';

describe('AI sourcing monetary grounding', () => {
  it('accepts only explicit non-negative integer minor-unit budgets', () => {
    expect(parseAiMinor('9007199254740993')).toBe(9007199254740993n);
    expect(parseAiMinor('9223372036854775808')).toBeUndefined();
    expect(parseAiMinor(undefined)).toBeUndefined();
    expect(parseAiMinor('-1')).toBeUndefined();
    expect(parseAiMinor('12.5')).toBeUndefined();
    expect(parseAiMinor('unknown')).toBeUndefined();
  });

  it('accepts image-backed requests without weakening content-type validation', async () => {
    const image = Object.assign(new ProductSourcingDto(), { imageBase64: 'aGVsbG8=', imageContentType: 'image/png' });
    expect(await validate(image)).toHaveLength(0);
    const missingType = Object.assign(new ProductSourcingDto(), { imageBase64: 'aGVsbG8=' });
    expect(() => validateProductSourcingInput(missingType)).toThrow('imageContentType is required');
  });

  it('generates clarification questions for missing commercial requirements', () => {
    const questions = requiredProductClarifications({ product_name: 'Bolt', clarification_questions: ['What size?'] });
    expect(questions).toEqual(expect.arrayContaining(['What size?', 'Which product category should be used for sourcing?', 'What quantity is required?', 'What is the maximum budget in minor currency units?']));
    expect(new Set(questions).size).toBe(questions.length);
  });

  it('excludes products without a verified supplier from recommendations', () => {
    const products = [{ id: 'verified', supplierProducts: [{ supplier: { verificationStatus: 'VERIFIED' } }] }, { id: 'pending', supplierProducts: [{ supplier: { verificationStatus: 'PENDING' } }] }];
    expect(onlyVerifiedCatalogueProducts(products).map(product => product.id)).toEqual(['verified']);
  });

  it('checks entitlement before creating a persistent product requirement', async () => {
    const create = jest.fn();
    const service = new SourcingIntelligenceService({ productRequirement: { create } } as any, {} as any, {} as any, { assertAllowed: jest.fn().mockRejectedValue(new Error('entitlement denied')) } as any);
    const dto = Object.assign(new ProductSourcingDto(), { text: 'source steel bolts' });
    await expect(service.extractAndRank({ organisationId: 'org-1', userId: 'user-1', permissions: [] } as any, dto)).rejects.toThrow('entitlement denied');
    expect(create).not.toHaveBeenCalled();
  });

  it('uses the catalogue-search feature boundary for embedding quota and provider assignment', async () => {
    const assertAllowed = jest.fn().mockResolvedValue(undefined);
    const embed = jest.fn().mockResolvedValue({ embeddings: [[1, 0]], processing_status: 'embedded', provider: 'local', model: 'catalogue-embed' });
    const prisma: any = {
      productRequirement: {
        create: jest.fn().mockResolvedValue({ id: 'requirement-1' }),
        update: jest.fn().mockResolvedValue({ id: 'requirement-1' }),
      },
      aiUsageRecord: { create: jest.fn().mockResolvedValue({}) },
      product: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn(async (callback: (tx: any) => unknown) => callback(prisma)),
    };
    const service = new SourcingIntelligenceService(prisma, { extractProductRequirement: jest.fn().mockResolvedValue({ product_name: 'Bolt', category: 'Hardware', quantity: '10', specifications: { size: 'M' }, dimensions: {}, material: 'Steel', budget_minor: '1000', currency: 'TZS', delivery_requirements: { destination: 'Dar es Salaam' }, clarification_questions: [], processing_status: 'extracted', provider: 'local', model: 'extractor' }), embed } as any, { record: jest.fn().mockResolvedValue({}) } as any, { assertAllowed } as any);

    await service.extractAndRank({ organisationId: 'org-1', userId: 'user-1' } as any, Object.assign(new ProductSourcingDto(), { text: 'source steel bolts' }));

    expect(assertAllowed).toHaveBeenNthCalledWith(1, 'org-1', 'product_sourcing_extraction');
    expect(assertAllowed).toHaveBeenNthCalledWith(2, 'org-1', 'product_catalogue_search');
    expect(embed).toHaveBeenCalledWith(expect.any(Array), { organisationId: 'org-1', feature: 'product_catalogue_search' });
  });
});
