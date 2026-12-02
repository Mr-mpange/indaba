import { aiFeatureEnabled, aiUsageCountsAgainstQuota, parseAiCostMinor, quotaForFeature, spendingLimitForFeature, usageFeatureAliases } from './usage.rules';

describe('AI quota rules', () => {
  it('requires exact feature keys and does not grant wildcard AI access', () => {
    expect(aiFeatureEnabled({ copilot: true, ai_features: true }, 'copilot')).toBe(true);
    expect(aiFeatureEnabled({ copilot: true, ai_features: true }, 'speech_transcription')).toBe(false);
  });
  it('uses a feature-specific quota when configured', () => {
    expect(quotaForFeature({ ai_requests: 100, speech_transcription: 3 }, 'speech_transcription')).toEqual({ limit: 3, scope: 'speech_transcription' });
  });

  it('falls back to the aggregate quota and rejects unsafe values', () => {
    expect(quotaForFeature({ ai_requests: 100 }, 'copilot')).toEqual({ limit: 100, scope: '*' });
    expect(quotaForFeature({ ai_requests: Number.MAX_SAFE_INTEGER + 1 }, 'copilot')).toBeNull();
  });

  it('accepts only explicit non-negative integer AI costs', () => {
    expect(parseAiCostMinor('125')).toBe(125n);
    expect(parseAiCostMinor(0)).toBe(0n);
    expect(parseAiCostMinor('-1')).toBeUndefined();
    expect(parseAiCostMinor('0.5')).toBeUndefined();
  });

  it('resolves tenant spending limits without accepting malformed values', () => {
    expect(spendingLimitForFeature({ spending_limits_minor: { copilot: '5000' } }, 'copilot')).toEqual({ limitMinor: 5000n, scope: 'copilot' });
    expect(spendingLimitForFeature({ ai_spending_limit_minor: '9000' }, 'translation')).toEqual({ limitMinor: 9000n, scope: '*' });
    expect(spendingLimitForFeature({ spending_limits_minor: { copilot: '-1' } }, 'copilot')).toBeNull();
  });

  it('does not count failed provider calls against quotas', () => {
    expect(aiUsageCountsAgainstQuota('answered')).toBe(true);
    expect(aiUsageCountsAgainstQuota('provider_unavailable')).toBe(false);
    expect(aiUsageCountsAgainstQuota('FAILED')).toBe(false);
  });

  it('groups child embedding records under their parent feature quota', () => {
    expect(usageFeatureAliases('copilot')).toEqual(['copilot', 'copilot_embedding']);
    expect(usageFeatureAliases('product_sourcing_extraction')).toEqual(['product_sourcing_extraction', 'product_catalogue_search']);
    expect(usageFeatureAliases('translation')).toEqual(['translation']);
  });
});
