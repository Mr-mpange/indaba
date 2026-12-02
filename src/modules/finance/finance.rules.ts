export const invoiceTransitions: Record<string, string[]> = { DRAFT: ['ISSUED', 'CANCELLED'], ISSUED: ['OVERDUE', 'CANCELLED'], OVERDUE: ['CANCELLED'], CANCELLED: [], PAID: [] };
export const expenseTransitions: Record<string, string[]> = { DRAFT: ['SUBMITTED', 'CANCELLED'], SUBMITTED: ['APPROVED', 'REJECTED', 'CANCELLED'], APPROVED: [], REJECTED: ['SUBMITTED'], CANCELLED: [] };

export function canFinanceTransition(transitions: Record<string, string[]>, from: string, to: string) {
  return transitions[from]?.includes(to) ?? false;
}

