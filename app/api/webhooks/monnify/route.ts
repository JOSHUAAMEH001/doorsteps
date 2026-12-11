import { NextResponse } from "next/server"
import { isMonnifyConfigured, isMonnifyReference, monnifySignatureMatches } from "@/lib/monnify"
import { confirmMonnifyPayment } from "@/lib/payments/monnify-confirm"

export const dynamic = "force-dynamic"

/**
 * Monnify webhook (set in Monnify Dashboard -> Developer -> Webhook URLs -> Transaction completion):
 *   https://www.doorsteps.com.ng/api/webhooks/monnify
 *
 * 1. The monnify-signature header must match an HMAC-SHA512 of the raw body keyed with our
 *    secret key, or the request is refused (401) and nothing is checked.
 * 2. Even a correctly signed webhook is only a hint: the order is marked paid only after
 *    Monnify's transaction query API (called with our own token) confirms the status and amount.
 * 3. Already-paid orders are acknowledged with 200, so Monnify stops retrying.
 */
export async function POST(request: Request) {
  if (!isMonnifyConfigured()) return NextResponse.json({ ok: false, message: "not configured" }, { status: 503 })

  const raw = await request.text()
  if (raw.length > 64_000) return NextResponse.json({ ok: false }, { status: 413 })

  if (!monnifySignatureMatches(raw, request.headers.get("monnify-signature"))) {
    console.warn("[monnify] webhook refused: signature did not match")
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  let payload: { eventType?: string; eventData?: { paymentReference?: string; product?: { reference?: string } } } | null = null
  try {
    payload = JSON.parse(raw)
  } catch {
    return NextResponse.json({ ok: false, message: "invalid json" }, { status: 400 })
  }

  // Only one-time checkout payments concern orders; acknowledge everything else so it isn't retried.
  if (payload?.eventType !== "SUCCESSFUL_TRANSACTION") return NextResponse.json({ ok: true, ignored: true })

  const ref = payload.eventData?.paymentReference ?? payload.eventData?.product?.reference
  if (typeof ref !== "string" || !isMonnifyReference(ref)) {
    // Not one of DOORS's checkout references (e.g. a payment made outside the app).
    return NextResponse.json({ ok: true, ignored: true })
  }

  const outcome = await confirmMonnifyPayment(ref)
  if (outcome.state === "error") {
    console.error(`[monnify] webhook ref=${ref} failed: ${outcome.detail}`)
    // 500 so Monnify retries later (it retries every 5 minutes, up to 12 times).
    return NextResponse.json({ ok: false }, { status: 500 })
  }
  if (outcome.state === "unknown_reference") console.warn(`[monnify] webhook for unknown ref=${ref}`)
  return NextResponse.json({ ok: true, state: outcome.state })
}
