import { isMonnifyConfigured, isMonnifyReference, isMonnifySandbox } from "@/lib/monnify"
import { isSquadConfigured, isSquadSandbox } from "@/lib/squad"
import { confirmMonnifyPayment } from "@/lib/payments/monnify-confirm"
import { confirmSquadPayment } from "@/lib/payments/squad-confirm"
import type { ConfirmOutcome, PaymentProvider } from "@/lib/payments/types"

export const PROVIDER_LABEL: Record<PaymentProvider, string> = {
  monnify: "Monnify (Moniepoint)",
  squad: "Squad (GTCO)",
}

/**
 * Which gateway new online payments use. PAYMENT_PROVIDER ("monnify" or "squad") picks one
 * explicitly; otherwise Monnify is used when its keys are set, then Squad. Null = no online payment.
 */
export function activeProvider(): PaymentProvider | null {
  const wanted = process.env.PAYMENT_PROVIDER?.trim().toLowerCase()
  if (wanted === "monnify") return isMonnifyConfigured() ? "monnify" : null
  if (wanted === "squad") return isSquadConfigured() ? "squad" : null
  if (isMonnifyConfigured()) return "monnify"
  if (isSquadConfigured()) return "squad"
  return null
}

export function isProviderSandbox(provider: PaymentProvider) {
  return provider === "monnify" ? isMonnifySandbox() : isSquadSandbox()
}

/** Which gateway issued a stored reference. Monnify references start with DRM, Squad's with DRS. */
export function providerForReference(reference: string): PaymentProvider {
  return isMonnifyReference(reference) ? "monnify" : "squad"
}

/** Re-checks a payment with the gateway that issued its reference. */
export async function confirmOnlinePayment(reference: string): Promise<ConfirmOutcome> {
  const provider = providerForReference(reference)
  if (provider === "monnify") {
    if (!isMonnifyConfigured()) return { state: "error", detail: "Monnify is not configured" }
    return confirmMonnifyPayment(reference)
  }
  if (!isSquadConfigured()) return { state: "error", detail: "Squad is not configured" }
  return confirmSquadPayment(reference)
}
