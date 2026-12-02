export const receiptScenarios = {
  match: { title: 'Successful match', reference: 'PAY-2026-042', receiptAmount: 48500, trustedAmount: 48500, confidence: '98%', risk: 'No simulated manipulation flags', match: 'Matched', warning: 'Review the original receipt and trusted record before approving.' },
  mismatch: { title: 'Mismatched amount', reference: 'PAY-2026-038', receiptAmount: 32400, trustedAmount: 30400, confidence: '96%', risk: 'Amount discrepancy', match: 'Mismatch', warning: 'Receipt and trusted record differ by ¥2,000. Manual review required.' },
  missing: { title: 'Missing reference', reference: 'Not found', receiptAmount: 125000, trustedAmount: 125000, confidence: '72%', risk: 'Reference unavailable', match: 'Unmatched', warning: 'Obtain a valid transaction reference before reconciliation.' },
  duplicate: { title: 'Duplicate receipt', reference: 'PAY-2026-042', receiptAmount: 48500, trustedAmount: 48500, confidence: '97%', risk: 'Possible duplicate', match: 'Duplicate', warning: 'This illustrative receipt reference already exists. Investigate before approval.' },
} as const;
export type ReceiptScenario = keyof typeof receiptScenarios;
export type Currency = 'USD' | 'CNY' | 'TZS';
export const illustrativeUsdRates: Record<Currency, number> = { USD: 1, CNY: 7.24, TZS: 2650 };
export function convertIllustrative(amount: number, from: Currency, to: Currency) { return amount / illustrativeUsdRates[from] * illustrativeUsdRates[to]; }