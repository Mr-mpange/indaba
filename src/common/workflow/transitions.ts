export const supplierPaymentTransitions: Record<string, string[]> = {
  DRAFT: ['SUBMITTED', 'CANCELLED'], SUBMITTED: ['UNDER_REVIEW', 'CANCELLED'], UNDER_REVIEW: ['APPROVED', 'REJECTED', 'CANCELLED'], APPROVED: ['SETTLED', 'CANCELLED'], SETTLED: [], REJECTED: [], CANCELLED: [],
};
export const exchangeTransitions: Record<string, string[]> = {
  DRAFT: ['QUOTED', 'CANCELLED'], QUOTED: ['APPROVAL_REQUIRED', 'EXPIRED', 'CANCELLED'], APPROVAL_REQUIRED: ['APPROVED', 'REJECTED', 'CANCELLED'], APPROVED: ['SETTLED', 'CANCELLED'], SETTLED: [], EXPIRED: [], REJECTED: [], CANCELLED: [],
};
export function canWorkflowTransition(map: Record<string, string[]>, from: string, to: string) { return map[from]?.includes(to) ?? false; }
