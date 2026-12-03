import { assertWebhookVerification, canSendFreeform, normalizeWhatsAppPhone, validateOffer, verifyMetaSignature } from './whatsapp.rules';
import { createHmac } from 'crypto';

describe('WhatsApp automation rules', () => {
  it('verifies Meta signatures against the unmodified request body', () => {
    const body = Buffer.from('{"entry":[]}');
    const signature = `sha256=${createHmac('sha256', 'secret').update(body).digest('hex')}`;
    expect(verifyMetaSignature(body, signature, 'secret')).toBe(true);
    expect(verifyMetaSignature(body, signature, 'wrong')).toBe(false);
  });

  it('requires the verified webhook challenge and enforces the customer care window', () => {
    expect(assertWebhookVerification('subscribe', 'token', 'token', 'challenge')).toBe('challenge');
    expect(assertWebhookVerification('subscribe', 'wrong', 'token', 'challenge')).toBeNull();
    const now = new Date('2026-12-03T00:00:00Z');
    expect(canSendFreeform(new Date(now.getTime() - 23 * 60 * 60 * 1000), now)).toBe(true);
    expect(canSendFreeform(new Date(now.getTime() - 25 * 60 * 60 * 1000), now)).toBe(false);
  });

  it('rejects offers below deterministic configured price limits', () => {
    expect(validateOffer({ amountMinor: 9000n, standardPriceMinor: 10000n, minimumPriceMinor: 8500n, maxDiscountPercent: 10 }).valid).toBe(true);
    expect(validateOffer({ amountMinor: 8999n, standardPriceMinor: 10000n, minimumPriceMinor: 8500n, maxDiscountPercent: 10 }).valid).toBe(false);
  });

  it('normalizes international WhatsApp identifiers', () => {
    expect(normalizeWhatsAppPhone('+255 712 345 678')).toBe('255712345678');
    expect(() => normalizeWhatsAppPhone('12')).toThrow();
  });
});
