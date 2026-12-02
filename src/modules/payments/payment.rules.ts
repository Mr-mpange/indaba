import { parseMinorAmount } from '../../common/finance/minor-amount';

const supportedReceiptCurrencies = new Set(['TZS', 'CNY', 'USD']);

export function extractReceiptAmount(extracted: unknown): { amountMinor: bigint; currency: string } | null {
  if (!extracted || typeof extracted !== 'object' || Array.isArray(extracted)) return null;
  const fields = extracted as Record<string, unknown>;
  const scalar = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value) && 'value' in value ? (value as Record<string, unknown>).value : value;
  const amount = scalar(fields.amount_minor ?? fields.amountMinor ?? fields.total_minor);
  const currency = scalar(fields.currency);
  if (typeof amount !== 'string' && typeof amount !== 'number' && typeof amount !== 'bigint') return null;
  if (typeof currency !== 'string' || !currency.trim()) return null;
  try {
    const normalizedCurrency = currency.trim().toUpperCase();
    if (!supportedReceiptCurrencies.has(normalizedCurrency)) return null;
    const amountMinor = parseMinorAmount(String(amount), 'receipt amount', true);
    return { amountMinor, currency: normalizedCurrency };
  } catch {
    return null;
  }
}

export function isReceiptProcessable(status: string, reviewState: string) {
  return status === 'PENDING' && reviewState !== 'APPROVED' && reviewState !== 'REJECTED';
}

export function assertReceiptProcessable(status: string, reviewState: string) {
  if (!isReceiptProcessable(status, reviewState)) {
    throw new Error('Finalized or non-pending receipts cannot be processed');
  }
}

export function assertReceiptReviewable(status: string, reviewState: string) {
  if (status !== 'PENDING') throw new Error('Only pending receipts can be reviewed');
  if (!['AWAITING_MANUAL_REVIEW', 'AWAITING_TRANSACTION_RECORDS'].includes(reviewState)) throw new Error('Receipt is not reviewable');
}

export function receiptProcessingFailureStatus(attempts: number, maxAttempts: number): 'DEAD_LETTER' | 'RETRY_WAIT' {
  return attempts + 1 >= maxAttempts ? 'DEAD_LETTER' : 'RETRY_WAIT';
}

export function receiptProcessingBackoffMs(attempts: number) {
  return Math.min(60 * 60_000, 2 ** Math.max(0, attempts) * 5_000);
}

export function validateTrustedReceiptEvidence(input: {
  receiptAmount: { amountMinor: bigint; currency: string } | null;
  allocations: Array<{ amountMinor: bigint; transaction: { amountMinor: bigint; currency: string } }>;
}) {
  if (!input.allocations.length) throw new Error('At least one trusted transaction allocation is required');
  for (const allocation of input.allocations) {
    if (allocation.amountMinor <= 0n) throw new Error('Trusted allocation amount must be positive');
    if (allocation.transaction.amountMinor <= 0n || allocation.amountMinor > allocation.transaction.amountMinor) throw new Error('Trusted allocation exceeds its transaction amount');
  }
  const currencies = new Set(input.allocations.map(allocation => allocation.transaction.currency.trim().toUpperCase()));
  if (currencies.size !== 1) throw new Error('Receipt allocations must use one currency');
  const currency = [...currencies][0];
  if (!supportedReceiptCurrencies.has(currency)) throw new Error('Receipt allocations use an unsupported currency');
  const allocated = input.allocations.reduce((sum, allocation) => sum + allocation.amountMinor, 0n);
  if (input.receiptAmount && (input.receiptAmount.currency.trim().toUpperCase() !== currency || input.receiptAmount.amountMinor !== allocated)) throw new Error('Trusted allocations do not reconcile to the extracted receipt amount');
  return { allocated, currency };
}

export function trustedApprovalAmount(input: {
  receiptAmount: { amountMinor: bigint; currency: string } | null;
  allocations: Array<{ amountMinor: bigint; transaction: { amountMinor: bigint; currency: string } }>;
}) {
  const evidence = validateTrustedReceiptEvidence(input);
  return input.receiptAmount ?? { amountMinor: evidence.allocated, currency: evidence.currency };
}
