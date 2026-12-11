import { createHmac, timingSafeEqual } from "node:crypto"

/**
 * Monnify (Moniepoint) payment gateway: server-side only.
 *
 * Online payment through Monnify switches on when all three are set in Vercel:
 *   MONNIFY_API_KEY        e.g. MK_TEST_...  (MK_PROD_... for live)
 *   MONNIFY_SECRET_KEY     the "Secret Key" on the same dashboard page
 *   MONNIFY_CONTRACT_CODE  the contract code on the same page
 * An API key starting with "MK_TEST_" talks to Monnify's sandbox; any other key talks to
 * the live API. Going live is a key swap: replace the three values with the live ones.
 *
 * Docs: https://developers.monnify.com (Authentication, Initialize transaction,
 * Verify transactions, Webhooks).
 */

const SANDBOX_URL = "https://sandbox.monnify.com"
const LIVE_URL = "https://api.monnify.com"

/** Monnify's documented source address for webhooks. */
export const MONNIFY_WEBHOOK_IP = "35.242.133.146"

export type MonnifyStatus = "PAID" | "OVERPAID" | "PARTIALLY_PAID" | "PENDING" | "FAILED" | "REVERSED" | "EXPIRED" | (string & {})

export type MonnifyVerification = {
  paymentReference: string
  transactionReference: string | null
  status: MonnifyStatus
  /** Naira actually received, as Monnify reports it. */
  amountPaid: number
  currency: string
  paymentMethod: string | null
}

function config() {
  const apiKey = process.env.MONNIFY_API_KEY?.trim()
  const secretKey = process.env.MONNIFY_SECRET_KEY?.trim()
  const contractCode = process.env.MONNIFY_CONTRACT_CODE?.trim()
  if (!apiKey || !secretKey || !contractCode) return null
  return { apiKey, secretKey, contractCode }
}

/** Online payment through Monnify is available only when all three keys are configured. */
export function isMonnifyConfigured() {
  return config() !== null
}

export function isMonnifySandbox() {
  return config()?.apiKey.startsWith("MK_TEST_") ?? true
}

function baseUrl() {
  // MONNIFY_API_BASE_URL is only for tests against a local mock; never set it in production.
  return process.env.MONNIFY_API_BASE_URL?.replace(/\/+$/, "") || (isMonnifySandbox() ? SANDBOX_URL : LIVE_URL)
}

/** Monnify payment references: start with DRM so the app knows which gateway to ask. */
export function newMonnifyReference(orderCode: string) {
  const code = orderCode.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 20)
  const stamp = Date.now().toString(36).toUpperCase()
  const random = Math.random().toString(36).slice(2, 8).toUpperCase()
  return `DRM${code}${stamp}${random}`.slice(0, 50)
}

export function isMonnifyReference(reference: string) {
  return /^DRM[A-Za-z0-9]{6,57}$/.test(reference)
}

/** Naira rounded to whole kobo, as a number Monnify accepts (e.g. 2550.5). */
export function toNaira(amount: number) {
  return Math.round(Number(amount) * 100) / 100
}

// Access tokens last about an hour. Cache one per server instance and refresh a minute early.
let cachedToken: { value: string; expiresAt: number; key: string } | null = null

async function accessToken(): Promise<string> {
  const cfg = config()
  if (!cfg) throw new Error("Monnify is not configured")
  const now = Date.now()
  if (cachedToken && cachedToken.key === cfg.apiKey && cachedToken.expiresAt > now + 60_000) return cachedToken.value

  const basic = Buffer.from(`${cfg.apiKey}:${cfg.secretKey}`).toString("base64")
  const response = await fetch(`${baseUrl()}/api/v1/auth/login`, {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, Accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
  })
  const body = (await response.json().catch(() => null)) as {
    requestSuccessful?: boolean
    responseMessage?: string
    responseBody?: { accessToken?: string; expiresIn?: number }
  } | null
  const token = body?.responseBody?.accessToken
  if (!response.ok || !body?.requestSuccessful || typeof token !== "string" || !token) {
    throw new Error(`login ${response.status}: ${body?.responseMessage ?? "no token"}`)
  }
  const ttlSeconds = Number(body.responseBody?.expiresIn) > 0 ? Number(body.responseBody?.expiresIn) : 3_000
  cachedToken = { value: token, expiresAt: now + ttlSeconds * 1000, key: cfg.apiKey }
  return token
}

async function monnifyFetch(path: string, init: RequestInit = {}) {
  const token = await accessToken()
  return fetch(`${baseUrl()}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json", ...init.headers },
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
  })
}

export type MonnifyInitiateInput = {
  amountNaira: number
  email: string
  customerName: string
  paymentReference: string
  redirectUrl: string
  orderCode: string
}

/** Starts a Monnify checkout and returns the hosted payment page URL (valid about 40 minutes). */
export async function initiateMonnifyPayment(input: MonnifyInitiateInput): Promise<{ ok: true; checkoutUrl: string } | { ok: false; reason: string }> {
  const cfg = config()
  if (!cfg) return { ok: false, reason: "not configured" }
  try {
    const amount = toNaira(input.amountNaira)
    const response = await monnifyFetch("/api/v1/merchant/transactions/init-transaction", {
      method: "POST",
      body: JSON.stringify({
        amount,
        customerName: input.customerName.slice(0, 80),
        customerEmail: input.email,
        paymentReference: input.paymentReference,
        paymentDescription: `DOORS order ${input.orderCode}`.slice(0, 100),
        currencyCode: "NGN",
        contractCode: cfg.contractCode,
        redirectUrl: input.redirectUrl,
        paymentMethods: ["CARD", "ACCOUNT_TRANSFER", "USSD"],
        metaData: { order_code: input.orderCode },
      }),
    })
    const body = (await response.json().catch(() => null)) as {
      requestSuccessful?: boolean
      responseMessage?: string
      responseBody?: { checkoutUrl?: string; paymentReference?: string }
    } | null
    const checkoutUrl = body?.responseBody?.checkoutUrl
    if (!response.ok || !body?.requestSuccessful || typeof checkoutUrl !== "string" || !/^https:\/\//.test(checkoutUrl)) {
      return { ok: false, reason: `initiate ${response.status}: ${body?.responseMessage ?? "no checkoutUrl"}` }
    }
    // Monnify advises checking the echoed values, in case a request was tampered with.
    if (body.responseBody?.paymentReference && body.responseBody.paymentReference !== input.paymentReference) {
      return { ok: false, reason: "initiate: reference in response differs from request" }
    }
    return { ok: true, checkoutUrl }
  } catch (error) {
    return { ok: false, reason: `initiate error: ${error instanceof Error ? error.message : String(error)}` }
  }
}

/**
 * Asks Monnify for the real status of a payment, by our own payment reference.
 * This is the only thing DOORS trusts: redirects and webhooks just tell us which reference to check.
 */
export async function verifyMonnifyPayment(paymentReference: string): Promise<{ ok: true; verification: MonnifyVerification } | { ok: false; reason: string; notFound?: boolean }> {
  if (!isMonnifyReference(paymentReference)) return { ok: false, reason: "invalid reference", notFound: true }
  try {
    const response = await monnifyFetch(`/api/v2/merchant/transactions/query?paymentReference=${encodeURIComponent(paymentReference)}`, { method: "GET" })
    const body = (await response.json().catch(() => null)) as {
      requestSuccessful?: boolean
      responseMessage?: string
      responseCode?: string
      responseBody?: {
        paymentReference?: string
        transactionReference?: string
        paymentStatus?: string
        amountPaid?: number | string
        currencyCode?: string
        currency?: string
        paymentMethod?: string
      }
    } | null
    // Monnify answers 404 (or a 99 response code) for a reference it has never seen,
    // which means the customer never opened or finished the checkout.
    if (response.status === 404 || (body && body.requestSuccessful === false && /not\s*found|does not exist|no transaction/i.test(body.responseMessage ?? ""))) {
      return { ok: false, reason: body?.responseMessage ?? "not found", notFound: true }
    }
    const data = body?.responseBody
    if (!response.ok || !body?.requestSuccessful || !data?.paymentStatus) {
      return { ok: false, reason: `verify ${response.status}: ${body?.responseMessage ?? "no data"}` }
    }
    return {
      ok: true,
      verification: {
        paymentReference: data.paymentReference ?? "",
        transactionReference: data.transactionReference ?? null,
        status: data.paymentStatus,
        amountPaid: Number(data.amountPaid),
        currency: data.currencyCode ?? data.currency ?? "",
        paymentMethod: data.paymentMethod ?? null,
      },
    }
  } catch (error) {
    return { ok: false, reason: `verify error: ${error instanceof Error ? error.message : String(error)}` }
  }
}

/**
 * Checks Monnify's monnify-signature header: HMAC-SHA512 of the raw request body,
 * keyed with the secret key, as lower-case hex.
 */
export function monnifySignatureMatches(rawBody: string, header: string | null) {
  const secret = config()?.secretKey
  if (!secret || !header) return false
  const expected = createHmac("sha512", secret).update(rawBody, "utf8").digest("hex")
  const given = header.trim().toLowerCase()
  if (given.length !== expected.length || !/^[0-9a-f]+$/.test(given)) return false
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected))
}

export type MonnifyDecision =
  | { result: "paid"; amountNaira: number }
  | { result: "pending" }
  | { result: "not_paid"; status: string }
  | { result: "mismatch"; detail: string }

/** Decides what a verified Monnify payment means for an order. Pure, so it can be unit-tested. */
export function decideMonnifyPayment(verification: MonnifyVerification, order: { total: number; paymentReference: string | null }): MonnifyDecision {
  if (order.paymentReference && verification.paymentReference && verification.paymentReference !== order.paymentReference) {
    return { result: "mismatch", detail: "reference differs from the order" }
  }
  const status = String(verification.status).toUpperCase()
  if (status === "PENDING") return { result: "pending" }
  if (status === "PARTIALLY_PAID") return { result: "mismatch", detail: `partially paid ${verification.amountPaid}` }
  if (status !== "PAID" && status !== "OVERPAID") return { result: "not_paid", status: verification.status }
  if (verification.currency && verification.currency.toUpperCase() !== "NGN") return { result: "mismatch", detail: `currency ${verification.currency}` }
  const expectedKobo = Math.round(Number(order.total) * 100)
  const paidKobo = Math.round(verification.amountPaid * 100)
  if (!Number.isFinite(paidKobo) || paidKobo < expectedKobo) {
    return { result: "mismatch", detail: `paid ${verification.amountPaid}, expected ${toNaira(order.total)}` }
  }
  return { result: "paid", amountNaira: toNaira(verification.amountPaid) }
}
