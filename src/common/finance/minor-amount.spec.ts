import { BadRequestException } from '@nestjs/common';
import { MAX_MINOR_AMOUNT, parseMinorAmount } from './minor-amount';

describe('minor amount boundary', () => {
  it('accepts values representable by PostgreSQL BIGINT', () => {
    expect(parseMinorAmount(MAX_MINOR_AMOUNT.toString(), 'amountMinor')).toBe(MAX_MINOR_AMOUNT);
    expect(parseMinorAmount('00012', 'amountMinor')).toBe(12n);
  });

  it('rejects malformed, non-positive and overflowing values', () => {
    expect(() => parseMinorAmount('-1', 'amountMinor')).toThrow(BadRequestException);
    expect(() => parseMinorAmount('1.5', 'amountMinor')).toThrow(BadRequestException);
    expect(() => parseMinorAmount('0', 'amountMinor', true)).toThrow(/positive/);
    expect(() => parseMinorAmount('9223372036854775808', 'amountMinor')).toThrow(/range/);
  });
});
