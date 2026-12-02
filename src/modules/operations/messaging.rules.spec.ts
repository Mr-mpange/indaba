import { BadRequestException } from '@nestjs/common';
import { normalizeMessageType } from './messaging.rules';

describe('messaging rules', () => {
  it('normalizes supported message types', () => {
    expect(normalizeMessageType()).toBe('TEXT');
    expect(normalizeMessageType(' voice ')).toBe('VOICE');
  });

  it('rejects unsupported message types', () => {
    expect(() => normalizeMessageType('SYSTEM')).toThrow(BadRequestException);
  });
});
