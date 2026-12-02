export function quotaForFeature(quotas: unknown, feature: string): { limit: number; scope: string } | null {
  if (!quotas || typeof quotas !== 'object' || Array.isArray(quotas)) return null;
  const values = quotas as Record<string, unknown>;
  const specific = values[feature];
  const raw = specific ?? values.ai_requests;
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 0) return null;
  return { limit: raw, scope: specific === undefined ? '*' : feature };
}

export function aiFeatureEnabled(features: unknown, feature: string) { return typeof features === 'object' && features !== null && !Array.isArray(features) && feature.trim().length > 0 && (features as Record<string, unknown>)[feature.trim()] === true; }
export function usageFeatureAliases(feature: string) { const normalized = feature.trim(); if (normalized === 'copilot') return ['copilot', 'copilot_embedding']; if (normalized === 'product_sourcing_extraction') return ['product_sourcing_extraction', 'product_catalogue_search']; return [normalized]; }

export function parseAiCostMinor(raw: unknown): bigint | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const value = String(raw);
  return /^\d+$/.test(value) ? BigInt(value) : undefined;
}

export function spendingLimitForFeature(quotas: unknown, feature: string): { limitMinor: bigint; scope: string } | null {
  if (!quotas || typeof quotas !== 'object' || Array.isArray(quotas)) return null;
  const values = quotas as Record<string, unknown>;
  const configured = values.spending_limits_minor ?? values.ai_spending_limit_minor ?? values.spendingLimitMinor;
  if (configured === undefined) return null;
  if (typeof configured === 'object' && configured !== null && !Array.isArray(configured)) {
    const scoped = configured as Record<string, unknown>;
    const raw = scoped[feature] ?? scoped.ai_requests ?? scoped['*'];
    const limitMinor = parseAiCostMinor(raw);
    return limitMinor === undefined ? null : { limitMinor, scope: scoped[feature] === undefined ? '*' : feature };
  }
  const limitMinor = parseAiCostMinor(configured);
  return limitMinor === undefined ? null : { limitMinor, scope: '*' };
}

export function aiUsageCountsAgainstQuota(status: string): boolean {
  return !['FAILED', 'PROVIDER_UNAVAILABLE'].includes(status.trim().toUpperCase());
}
