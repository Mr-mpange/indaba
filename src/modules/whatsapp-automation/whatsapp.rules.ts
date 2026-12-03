import { createHmac, timingSafeEqual } from 'crypto';

export const dealStatuses = ['NEW', 'REQUIREMENTS_GATHERING', 'NEGOTIATING', 'OFFER_PRESENTED', 'ACCEPTED', 'AWAITING_PAYMENT', 'PAID', 'CONVERTED_TO_ORDER', 'EXPIRED', 'CANCELLED'] as const;

export function verifyMetaSignature(rawBody: Buffer, signature: string | undefined, appSecret: string | undefined) {
  if (!appSecret || !signature?.startsWith('sha256=')) return false;
  const expected = Buffer.from(`sha256=${createHmac('sha256', appSecret).update(rawBody).digest('hex')}`);
  const supplied = Buffer.from(signature);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export function canSendFreeform(lastCustomerMessageAt: Date | null | undefined, now = new Date()) {
  return !!lastCustomerMessageAt && now.getTime() - lastCustomerMessageAt.getTime() < 24 * 60 * 60 * 1000;
}

export function validateOffer(input: { amountMinor: bigint; standardPriceMinor: bigint; minimumPriceMinor: bigint; maxDiscountPercent: number }) {
  if (input.amountMinor <= 0n || input.standardPriceMinor <= 0n || input.minimumPriceMinor <= 0n) return { valid: false, reason: 'Prices must be positive' };
  if (input.minimumPriceMinor > input.standardPriceMinor) return { valid: false, reason: 'Configured minimum exceeds standard price' };
  if (input.amountMinor > input.standardPriceMinor) return { valid: false, reason: 'Offer exceeds the configured standard service price' };
  const floorByDiscount = input.standardPriceMinor * BigInt(Math.max(0, 100 - Math.min(100, input.maxDiscountPercent))) / 100n;
  const floor = input.minimumPriceMinor > floorByDiscount ? input.minimumPriceMinor : floorByDiscount;
  return input.amountMinor >= floor
    ? { valid: true, floorMinor: floor.toString() }
    : { valid: false, floorMinor: floor.toString(), reason: 'Offer exceeds the authorised discount limit' };
}

export function assertWebhookVerification(mode: string | undefined, token: string | undefined, configuredToken: string | undefined, challenge: string | undefined) {
  if (mode !== 'subscribe' || !configuredToken || token !== configuredToken || !challenge) return null;
  return challenge;
}

export function normalizeWhatsAppPhone(value: string) {
  const digits = value.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) throw new Error('WhatsApp phone number is invalid');
  return digits;
}
