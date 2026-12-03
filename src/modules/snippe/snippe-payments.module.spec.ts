import { normalizeTanzanianNumber, snippeWebhookSignature, verifySnippeWebhook } from './snippe-payments.module';

describe('Snippe payment rules', () => {
  it.each([
    ['0712345678', '255712345678'],
    ['+255 712 345 678', '255712345678'],
    ['255712345678', '255712345678'],
  ])('normalizes Tanzania mobile numbers', (input, expected) => {
    expect(normalizeTanzanianNumber(input)).toBe(expected);
  });

  it.each(['1234567890', '+254712345678', '071234567', 'not-a-number'])('rejects invalid Tanzania mobile number %s', input => {
    expect(() => normalizeTanzanianNumber(input)).toThrow();
  });

  it('verifies raw-body HMAC signatures and rejects replay or tampering', () => {
    const secret = 'whsec-test-only'; const timestamp = '1765000000'; const raw = Buffer.from('{"type":"payment.completed","data":{"reference":"pi_1"}}');
    const signature = snippeWebhookSignature(secret, timestamp, raw);
    expect(verifySnippeWebhook(secret, timestamp, signature, raw, 1765000000)).toBe(true);
    expect(verifySnippeWebhook(secret, timestamp, signature, Buffer.from(`${raw.toString()} `), 1765000000)).toBe(false);
    expect(verifySnippeWebhook(secret, timestamp, signature, raw, 1765001000)).toBe(false);
    expect(verifySnippeWebhook(secret, timestamp, `${signature.slice(0, -1)}0`, raw, 1765000000)).toBe(false);
  });
});
