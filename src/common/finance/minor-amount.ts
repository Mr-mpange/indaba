import { BadRequestException } from '@nestjs/common';

// PostgreSQL BIGINT is signed; all platform monetary values are non-negative minor units.
export const MAX_MINOR_AMOUNT = 9_223_372_036_854_775_807n;

export function parseMinorAmount(raw: unknown, field: string, positive = false): bigint {
  const valueText = typeof raw === 'string' ? raw.trim() : typeof raw === 'bigint' ? raw.toString() : typeof raw === 'number' && Number.isSafeInteger(raw) ? String(raw) : '';
  if (!/^\d+$/.test(valueText)) throw new BadRequestException(`${field} must be a non-negative integer amount in minor units`);
  const value = BigInt(valueText);
  if (value > MAX_MINOR_AMOUNT) throw new BadRequestException(`${field} exceeds the supported minor-unit amount range`);
  if (positive && value <= 0n) throw new BadRequestException(`${field} must be positive`);
  return value;
}
