export function parseBeneficiary(raw: string): Record<string, unknown> {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error('Beneficiary must be valid JSON'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Beneficiary must be a JSON object');
  const object = value as Record<string, unknown>;
  if (!Object.keys(object).length) throw new Error('Beneficiary must contain payment details');
  return object;
}
export function canonicalBeneficiary(value: unknown): string {
  const normalize = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(normalize);
    if (input && typeof input === 'object') return Object.fromEntries(Object.entries(input as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, normalize(item)]));
    return input;
  };
  return JSON.stringify(normalize(value));
}
