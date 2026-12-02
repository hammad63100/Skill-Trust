export const transactionStates = [
  "AWAITING_SIGNATURE",
  "SUBMITTED",
  "CONFIRMING",
  "CONFIRMED",
  "UNRESOLVED",
  "REVERTED",
  "CANCELLED",
  "SUPERSEDED",
] as const;
export type TransactionState = (typeof transactionStates)[number];

const nextStates: Record<TransactionState, readonly TransactionState[]> = {
  AWAITING_SIGNATURE: ["SUBMITTED", "UNRESOLVED", "CANCELLED"],
  SUBMITTED: ["CONFIRMING", "UNRESOLVED", "REVERTED", "SUPERSEDED"],
  CONFIRMING: ["CONFIRMED", "UNRESOLVED", "REVERTED", "SUPERSEDED"],
  CONFIRMED: ["UNRESOLVED"],
  UNRESOLVED: [
    "SUBMITTED",
    "CONFIRMING",
    "REVERTED",
    "SUPERSEDED",
    "CANCELLED",
  ],
  REVERTED: ["UNRESOLVED"],
  CANCELLED: [],
  SUPERSEDED: ["UNRESOLVED"],
};

export function canTransitionTransaction(
  from: TransactionState,
  to: TransactionState,
): boolean {
  return nextStates[from].includes(to);
}
