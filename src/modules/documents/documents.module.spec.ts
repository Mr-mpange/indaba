import { validate } from 'class-validator';
import { DocumentSearchQueryDto, DocumentsService, IndexDocumentDto, RegisterDocumentDto, documentClassifications, retentionDate } from './documents.module';
import { createHash } from 'crypto';
import { BadRequestException } from '@nestjs/common';

describe('document indexing and retrieval contracts', () => {
  it('accepts bounded search pagination', async () => {
    const query = Object.assign(new DocumentSearchQueryDto(), { q: 'payment terms', page: 2, pageSize: 100 });
    expect(await validate(query)).toHaveLength(0);
  });

  it('rejects non-positive search pagination and oversized index text', async () => {
    const query = Object.assign(new DocumentSearchQueryDto(), { page: 0, pageSize: 0 });
    expect((await validate(query)).map(error => error.property)).toEqual(expect.arrayContaining(['page', 'pageSize']));

    const index = Object.assign(new IndexDocumentDto(), { text: 'x'.repeat(2_000_001) });
    expect((await validate(index)).map(error => error.property)).toContain('text');
  });

  it('requires document retention dates to be in the future', () => {
    expect(retentionDate('2099-01-01T00:00:00.000Z')).toBeInstanceOf(Date);
    expect(() => retentionDate('2020-01-01T00:00:00.000Z')).toThrow('future date');
  });

  it('uses the same supported classification allowlist for registered documents', async () => {
    expect(documentClassifications).toContain('bills-of-lading');
    const dto = Object.assign(new RegisterDocumentDto(), { classification: 'arbitrary', objectKey: 'org-1/invoices/2026/object', originalName: 'invoice.pdf', mimeType: 'application/pdf', byteSize: 1, sha256: 'a'.repeat(64) });
    expect((await validate(dto)).map(error => error.property)).toContain('classification');
  });

  it('rejects registered metadata when the private object does not match', async () => {
    const bytes = Buffer.from('%PDF-1.7\nactual document');
    const storage = { read: jest.fn((_key: string, expectedMimeType?: string) => { if (expectedMimeType !== 'application/pdf') throw new BadRequestException('File content does not match its declared type'); return Promise.resolve(bytes); }) };
    const prisma = { $transaction: jest.fn() };
    const service = new DocumentsService(prisma as any, storage as any, {} as any, {} as any);
    const dto = Object.assign(new RegisterDocumentDto(), { objectKey: 'org-1/invoices/2026/object', originalName: 'invoice.pdf', mimeType: 'application/pdf', byteSize: bytes.length, sha256: createHash('sha256').update('different').digest('hex'), classification: 'invoices' });
    await expect(service.register({ userId: 'user-1', organisationId: 'org-1', permissions: [] } as any, dto)).rejects.toThrow('metadata');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects a registered object whose declared MIME type disagrees with its content', async () => {
    const bytes = Buffer.from('%PDF-1.7\nactual document');
    const storage = { read: jest.fn((_key: string, expectedMimeType?: string) => { if (expectedMimeType !== 'application/pdf') throw new BadRequestException('File content does not match its declared type'); return Promise.resolve(bytes); }) };
    const service = new DocumentsService({ $transaction: jest.fn() } as any, storage as any, {} as any, {} as any);
    const dto = Object.assign(new RegisterDocumentDto(), { objectKey: 'org-1/invoices/2026/object', originalName: 'invoice.png', mimeType: 'image/png', byteSize: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), classification: 'invoices' });
    await expect(service.register({ userId: 'user-1', organisationId: 'org-1', permissions: [] } as any, dto)).rejects.toThrow('declared type');
  });

  it('rejects registering an object from another organisation namespace', async () => {
    const service = new DocumentsService({ $transaction: jest.fn() } as any, { read: jest.fn() } as any, {} as any, {} as any);
    const dto = Object.assign(new RegisterDocumentDto(), { objectKey: 'org-2/invoices/2026/object', originalName: 'invoice.pdf', mimeType: 'application/pdf', byteSize: 1, sha256: 'a'.repeat(64), classification: 'invoices' });
    await expect(service.register({ userId: 'user-1', organisationId: 'org-1', permissions: [] } as any, dto)).rejects.toThrow('Invalid private document object key');
  });

  it('uses the tenant document-embedding assignment for semantic search', async () => {
    const findMany = jest.fn().mockResolvedValue([{ id: 'chunk-1', content: 'payment terms', chunkIndex: 0, embedding: [1, 0], document: { id: 'doc-1', originalName: 'terms.pdf', classification: 'contracts', sha256: 'a'.repeat(64) } }]);
    const ai = { embed: jest.fn().mockResolvedValue({ embeddings: [[1, 0]], processing_status: 'embedded' }) };
    const service = new DocumentsService({ documentChunk: { findMany } } as any, {} as any, ai as any, {} as any);
    await expect(service.search({ userId: 'user-1', organisationId: 'org-1', permissions: [] } as any, Object.assign(new DocumentSearchQueryDto(), { q: 'payment terms', page: 1, pageSize: 20 }))).resolves.toMatchObject({ retrievalMode: 'embedding_or_lexical_fallback', total: 1 });
    expect(ai.embed).toHaveBeenCalledWith(['payment terms'], { organisationId: 'org-1', feature: 'document_embedding' });
  });

  it('falls back to lexical retrieval without calling embeddings when entitlement is absent', async () => {
    const ai = { embed: jest.fn() };
    const prisma: any = { documentChunk: { findMany: jest.fn().mockResolvedValue([{ id: 'chunk-1', content: 'payment terms', chunkIndex: 0, embedding: [1, 0], document: { id: 'doc-1', originalName: 'terms.pdf', classification: 'contracts', sha256: 'a'.repeat(64) } }]) }, organisationSubscription: { findFirst: jest.fn().mockResolvedValue(null) } };
    const service = new DocumentsService(prisma, {} as any, ai as any, {} as any);
    await expect(service.search({ userId: 'user-1', organisationId: 'org-1', permissions: [] } as any, Object.assign(new DocumentSearchQueryDto(), { q: 'payment terms', page: 1, pageSize: 20 }))).resolves.toMatchObject({ retrievalMode: 'lexical', total: 1 });
    expect(ai.embed).not.toHaveBeenCalled();
  });

  it('pushes tenant, restricted-grant and retention predicates into retrieval', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const service = new DocumentsService({ documentChunk: { findMany } } as any, {} as any, { embed: jest.fn() } as any, {} as any);
    await service.search({ userId: 'user-1', organisationId: 'org-1', permissions: [] } as any, Object.assign(new DocumentSearchQueryDto(), { q: 'contract', page: 1, pageSize: 10 }));
    const where = findMany.mock.calls[0][0].where;
    expect(where.document.organisationId).toBe('org-1');
    expect(where.document.AND).toEqual(expect.arrayContaining([
      { OR: [{ restricted: false }, { restricted: true, accessGrants: { some: { userId: 'user-1', permission: { in: ['READ', 'WRITE', 'ADMIN'] } } } }] },
      { OR: [{ retentionUntil: null }, { retentionUntil: { gte: expect.any(Date) } }] },
    ]));
  });

  it('rejects extraction versions that do not belong to the document before queueing', async () => {
    const prisma: any = {
      document: { findFirstOrThrow: jest.fn().mockResolvedValue({ id: 'doc-1', organisationId: 'org-1', retentionUntil: null, sha256: 'a'.repeat(64) }) },
      documentVersion: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(),
    };
    const service = new DocumentsService(prisma, {} as any, {} as any, {} as any);

    await expect(service.extract({ userId: 'user-1', organisationId: 'org-1', permissions: [] } as any, 'doc-1', { versionId: 'version-other' })).rejects.toThrow('not found for this document');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
