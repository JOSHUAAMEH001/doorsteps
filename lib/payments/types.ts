export type PaymentProvider = "monnify" | "squad"

/** The result of checking one online payment with its gateway. Same shape for every gateway. */
export type ConfirmOutcome =
  | { state: "paid"; orderCode: string; alreadyPaid: boolean }
  | { state: "pending"; orderCode: string | null }
  | { state: "not_paid"; orderCode: string | null; providerStatus: string }
  | { state: "unknown_reference" }
  | { state: "needs_review"; orderCode: string | null; detail: string }
  | { state: "error"; detail: string }
