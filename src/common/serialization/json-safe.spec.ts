import { installJsonSafeSerialization } from './json-safe';

describe('JSON-safe serialization boundary', () => {
  it('serializes bigint monetary values as decimal strings', () => {
    installJsonSafeSerialization();
    expect(JSON.stringify({ amountMinor: 125000n })).toBe('{"amountMinor":"125000"}');
  });
});
