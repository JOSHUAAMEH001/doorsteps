// DOORS "send-push" Edge Function.
//
// Delivers queued rows from public.notifications as Web Push messages to every device the
// person turned notifications on for (public.push_subscriptions).
//
// - Called by the database (public.push_kick(), via pg_net) right after notifications are
//   created. The call must carry the random secret stored in public.push_config.kick_secret,
//   so nobody else can trigger it. The request body is ignored: the function only ever sends
//   what is already queued in the database.
// - The first time it runs it creates the VAPID key pair (the app's push identity) and stores
//   it in public.push_config. The private key never leaves Supabase.
// - Uses the service role key that Supabase provides to Edge Functions automatically.
import { createClient } from "npm:@supabase/supabase-js@2.49.4"
import webpush from "npm:web-push@3.6.7"

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
const CONTACT = "https://www.doorsteps.com.ng"
const BATCH = 50
const MAX_ROUNDS = 6

const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })

type Config = { vapid_public_key: string | null; vapid_private_key: string | null; kick_secret: string }
type Job = { id: string; user_id: string; title: string; body: string; link: string | null; order_id: string | null }
type Subscription = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string; failures: number }

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })

// ---- Android app (Firebase Cloud Messaging, HTTP v1) -------------------------------------
// Optional: only runs when the FIREBASE_SERVICE_ACCOUNT secret (the service account JSON from
// Firebase) is set and the person has a registered phone in public.device_tokens. Anything that
// goes wrong here is logged and never affects the web push below.
type ServiceAccount = { project_id: string; client_email: string; private_key: string }
type DeviceToken = { id: string; user_id: string; token: string }

// Reported in the response so a missing or broken secret is visible without reading logs.
let fcmStatus: "off-no-secret" | "off-bad-secret" | "on" = "off-no-secret"

function loadServiceAccount(): ServiceAccount | null {
  const raw = Deno.env.get("FIREBASE_SERVICE_ACCOUNT")
  if (!raw) { fcmStatus = "off-no-secret"; return null }
  try {
    const parsed = JSON.parse(raw)
    if (parsed.project_id && parsed.client_email && parsed.private_key) { fcmStatus = "on"; return parsed as ServiceAccount }
  } catch { /* fall through */ }
  fcmStatus = "off-bad-secret"
  console.error("[send-push] FIREBASE_SERVICE_ACCOUNT is set but is not valid service account JSON")
  return null
}

const b64url = (input: ArrayBuffer | string) => {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input)
  let bin = ""
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

let fcmAuth: { token: string; expiresAt: number } | null = null
async function fcmAccessToken(sa: ServiceAccount): Promise<string> {
  if (fcmAuth && fcmAuth.expiresAt - Date.now() > 60_000) return fcmAuth.token
  const now = Math.floor(Date.now() / 1000)
  const unsigned = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }))}`
  const pem = sa.private_key.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s+/g, "")
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"])
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned))
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${b64url(signature)}` }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok || !body.access_token) throw new Error(`Google token request failed (${res.status})`)
  fcmAuth = { token: body.access_token as string, expiresAt: Date.now() + (Number(body.expires_in) || 3600) * 1000 }
  return fcmAuth.token
}

/** "ok", "gone" (the phone no longer has the app: stop using this token) or "temporary". */
async function sendFcm(sa: ServiceAccount, deviceToken: string, job: Job): Promise<"ok" | "gone" | "temporary"> {
  const access = await fcmAccessToken(sa)
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: {
        token: deviceToken,
        notification: { title: job.title, body: job.body },
        data: { link: job.link ?? "/", order_id: job.order_id ?? "", notification_id: job.id },
        android: {
          priority: "HIGH",
          ttl: "21600s",
          notification: {
            // Must match MainActivity.ORDERS_CHANNEL_ID in the Android app (loud alarm channel).
            channel_id: "doors_orders",
            sound: "doors_alarm",
            tag: job.order_id ?? job.id,
            default_vibrate_timings: false,
            vibrate_timings: ["0s", "0.5s", "0.2s", "0.5s", "0.2s", "0.5s", "0.2s", "0.5s"],
            notification_priority: "PRIORITY_MAX",
            visibility: "PUBLIC",
          },
        },
      },
    }),
  })
  if (res.ok) return "ok"
  const text = await res.text().catch(() => "")
  if (res.status === 404 || /UNREGISTERED|INVALID_ARGUMENT/.test(text)) return "gone"
  console.error("[send-push] FCM failed", res.status, text.slice(0, 300))
  return "temporary"
}

async function readConfig(): Promise<Config> {
  const { data, error } = await db.from("push_config").select("vapid_public_key, vapid_private_key, kick_secret").eq("id", true).single()
  if (error || !data) throw new Error(`push_config unavailable: ${error?.message ?? "no row"}`)
  return data as Config
}

/** Loads the config, creating the VAPID keys on the very first run. */
async function loadConfig(): Promise<Config> {
  const config = await readConfig()
  if (config.vapid_public_key && config.vapid_private_key) return config
  const keys = webpush.generateVAPIDKeys()
  // Only fills empty keys, so two runs at once can't overwrite each other.
  await db.from("push_config")
    .update({ vapid_public_key: keys.publicKey, vapid_private_key: keys.privateKey })
    .eq("id", true)
    .is("vapid_public_key", null)
  return await readConfig()
}

function sameSecret(given: string, expected: string) {
  if (!given || given.length !== expected.length) return false
  let diff = 0
  for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i)
  return diff === 0
}

Deno.serve(async (req) => {
  try {
    const config = await loadConfig()
    if (req.method !== "POST" || !sameSecret(req.headers.get("x-doors-push-key") ?? "", config.kick_secret)) {
      return json({ ok: false, error: "unauthorized" }, 401)
    }
    webpush.setVapidDetails(CONTACT, config.vapid_public_key!, config.vapid_private_key!)
    const firebase = loadServiceAccount()

    let sent = 0
    let removed = 0
    let failed = 0
    let noDevice = 0
    const retry: string[] = []

    for (let round = 0; round < MAX_ROUNDS; round++) {
      const { data, error } = await db.rpc("push_claim", { p_limit: BATCH })
      if (error) throw error
      const jobs = (data ?? []) as Job[]
      if (jobs.length === 0) break

      const userIds = [...new Set(jobs.map((job) => job.user_id))]
      const { data: subRows, error: subError } = await db
        .from("push_subscriptions")
        .select("id, user_id, endpoint, p256dh, auth, failures")
        .in("user_id", userIds)
        .is("revoked_at", null)
      if (subError) throw subError
      const subs = (subRows ?? []) as Subscription[]

      // Android app phones (skipped quietly when the secret or the table isn't there yet).
      let phones: DeviceToken[] = []
      if (firebase) {
        const { data: tokenRows, error: tokenError } = await db.from("device_tokens").select("id, user_id, token").in("user_id", userIds).is("revoked_at", null)
        if (tokenError) console.error("[send-push] device_tokens unavailable", tokenError.message)
        else phones = (tokenRows ?? []) as DeviceToken[]
      }

      for (const job of jobs) {
        const targets = subs.filter((s) => s.user_id === job.user_id)
        const jobPhones = phones.filter((p) => p.user_id === job.user_id)
        if (targets.length === 0 && jobPhones.length === 0) { noDevice++; continue }
        let phoneTemporaryFailure = false
        await Promise.all(jobPhones.map(async (p) => {
          try {
            const result = await sendFcm(firebase!, p.token, job)
            if (result === "ok") { sent++; await db.from("device_tokens").update({ last_seen_at: new Date().toISOString() }).eq("id", p.id) }
            else if (result === "gone") { removed++; await db.from("device_tokens").update({ revoked_at: new Date().toISOString() }).eq("id", p.id) }
            else { failed++; phoneTemporaryFailure = true }
          } catch (error) {
            failed++
            phoneTemporaryFailure = true
            console.error("[send-push] FCM crashed", (error as Error).message)
          }
        }))
        const payload = JSON.stringify({ id: job.id, title: job.title, body: job.body, link: job.link ?? "/", tag: job.order_id ?? job.id })
        let anyTemporaryFailure = phoneTemporaryFailure
        await Promise.all(targets.map(async (s) => {
          try {
            await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 6 * 60 * 60, urgency: "high" })
            sent++
            await db.from("push_subscriptions").update({ last_success_at: new Date().toISOString(), failures: 0 }).eq("id", s.id)
          } catch (error) {
            const status = (error as { statusCode?: number }).statusCode
            if (status === 404 || status === 410) {
              // The phone/browser has thrown this subscription away: stop using it.
              removed++
              await db.from("push_subscriptions").update({ revoked_at: new Date().toISOString() }).eq("id", s.id)
            } else {
              failed++
              anyTemporaryFailure = true
              console.error("[send-push] delivery failed", status, (error as Error).message)
              const failures = s.failures + 1
              await db.from("push_subscriptions")
                .update(failures >= 20 ? { failures, revoked_at: new Date().toISOString() } : { failures })
                .eq("id", s.id)
            }
          }
        }))
        if (anyTemporaryFailure) retry.push(job.id)
      }
      if (jobs.length < BATCH) break
    }

    // Temporary failures are tried again on the next run (at most 3 attempts, within a day).
    if (retry.length) await db.from("notifications").update({ pushed_at: null }).in("id", retry)

    return json({ ok: true, sent, removed, failed, noDevice, fcm: fcmStatus })
  } catch (error) {
    console.error("[send-push] crashed", error)
    return json({ ok: false, error: "failed" }, 500)
  }
})
