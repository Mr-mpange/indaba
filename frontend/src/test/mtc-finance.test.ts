import { describe, expect, it } from 'vitest';
import { receiptScenarios } from '@/lib/mtc-finance';
describe('Simulated receipt reconciliation', () => {
  it('matches equal amounts separately from extraction confidence', () => { expect(receiptScenarios.match.receiptAmount).toBe(receiptScenarios.match.trustedAmount); expect(receiptScenarios.match.match).toBe('Matched'); });
  it('flags mismatched amounts for manual review', () => { expect(receiptScenarios.mismatch.receiptAmount - receiptScenarios.mismatch.trustedAmount).toBe(2000); expect(receiptScenarios.mismatch.match).toBe('Mismatch'); });
  it('does not match a receipt missing its reference', () => { expect(receiptScenarios.missing.reference).toBe('Not found'); expect(receiptScenarios.missing.match).toBe('Unmatched'); });
  it('flags duplicate receipts even if amounts match', () => { expect(receiptScenarios.duplicate.receiptAmount).toBe(receiptScenarios.duplicate.trustedAmount); expect(receiptScenarios.duplicate.match).toBe('Duplicate'); });
});