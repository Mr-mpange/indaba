export function allocationResult(transactionAmount: bigint, alreadyAllocated: bigint, requested: bigint): { allocated: bigint; status: 'PARTIALLY_ALLOCATED' | 'MATCHED' } {
  if (transactionAmount <= 0n) throw new Error('Trusted transaction amount must be positive');
  if (requested <= 0n) throw new Error('Allocation amount must be positive');
  const allocated = alreadyAllocated + requested;
  if (allocated > transactionAmount) throw new Error('Allocation exceeds trusted transaction amount');
  return { allocated, status: allocated === transactionAmount ? 'MATCHED' : 'PARTIALLY_ALLOCATED' };
}

export function assertAllocationRetry(existingAmount: bigint, requestedAmount: bigint) {
  if (existingAmount !== requestedAmount) throw new Error('An allocation for this receipt and transaction already exists with a different amount');
  return true;
}

export function parseOccurredAt(value: string): Date {
  const occurredAt = new Date(value);
  if (!value || Number.isNaN(occurredAt.getTime())) throw new Error('occurredAt must be a valid ISO date');
  return occurredAt;
}
