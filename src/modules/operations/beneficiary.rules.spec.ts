import { canonicalBeneficiary, parseBeneficiary } from './beneficiary.rules';

describe('beneficiary rules', () => {
  it('requires a non-empty JSON object', () => {
    expect(parseBeneficiary('{"accountName":"MTC"}')).toEqual({ accountName: 'MTC' });
    expect(() => parseBeneficiary('null')).toThrow();
    expect(() => parseBeneficiary('[]')).toThrow();
    expect(() => parseBeneficiary('{}')).toThrow();
  });

  it('canonicalizes nested object key order for idempotency comparisons', () => {
    expect(canonicalBeneficiary({ bank: { swift: 'X', account: 'Y' }, name: 'A' }))
      .toBe(canonicalBeneficiary({ name: 'A', bank: { account: 'Y', swift: 'X' } }));
  });
});
