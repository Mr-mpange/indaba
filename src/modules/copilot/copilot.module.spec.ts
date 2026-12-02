import { copilotConversationHistory, copilotLocalDayWindow, copilotPermissionScope, rankCopilotChunks } from './copilot.module';

describe('Copilot permission scope', () => {
  it('exposes only records covered by the caller permissions', () => {
    expect(copilotPermissionScope(['crm.view', 'payments.view'])).toEqual({ customers: true, suppliers: false, products: false, quotations: false, procurementOrders: false, sourcingRequests: false, payments: true, warehouses: false, shipments: false, receipts: true });
  });

  it('allows the explicit platform wildcard', () => {
    expect(Object.values(copilotPermissionScope(['*'])).every(Boolean)).toBe(true);
  });

  it('ranks permitted chunks by embedding similarity while retaining lexical fallback', () => {
    const ranked = rankCopilotChunks([
      { content: 'warehouse capacity and pricing', embedding: [1, 0] },
      { content: 'supplier contract terms', embedding: [0, 1] },
      { content: 'warehouse availability', embedding: undefined },
    ], 'warehouse', [1, 0]);
    expect(ranked[0].chunk.content).toContain('warehouse capacity');
    expect(ranked.some(item => item.chunk.content === 'warehouse availability')).toBe(true);
    expect(ranked.find(item => item.chunk.content === 'warehouse capacity and pricing')?.score).toBeGreaterThan(0.9);
  });

  it('preserves bounded conversation history in chronological order as untrusted context', () => {
    expect(copilotConversationHistory([
      { role: 'USER', body: 'newer', language: 'sw' },
      { role: 'ASSISTANT', body: 'older', language: 'en' },
    ])).toEqual([
      { role: 'ASSISTANT', body: 'older', language: 'en', untrusted: true },
      { role: 'USER', body: 'newer', language: 'sw', untrusted: true },
    ]);
  });

  it('uses the organisation local calendar day for today activity queries', () => {
    expect(copilotLocalDayWindow(new Date('2026-12-02T12:00:00.000Z'), 'Africa/Dar_es_Salaam')).toEqual({
      date: '2026-12-02',
      timeZone: 'Africa/Dar_es_Salaam',
      start: new Date('2026-12-01T21:00:00.000Z'),
      end: new Date('2026-12-02T21:00:00.000Z'),
    });
  });
});
