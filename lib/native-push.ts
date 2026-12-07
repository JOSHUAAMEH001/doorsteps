"use client"

import { removeDeviceToken, saveDeviceToken } from "@/app/actions/notifications"

/**
 * The DOORS Android app (a Capacitor shell around this website) exposes Firebase push through
 * window.Capacitor. In a normal browser none of this exists and every function is a no-op.
 */
type PushPlugin = {
  checkPermissions(): Promise<{ receive: string }>
  requestPermissions(): Promise<{ receive: string }>
  register(): Promise<void>
  addListener(event: string, cb: (payload: { value?: string; error?: string }) => void): Promise<{ remove: () => void }>
}
type CapacitorGlobal = { isNativePlatform?: () => boolean; Plugins?: { PushNotifications?: PushPlugin } }

function capacitor(): CapacitorGlobal | null {
  if (typeof window === "undefined") return null
  return (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor ?? null
}

export function isNativeApp(): boolean {
  return Boolean(capacitor()?.isNativePlatform?.())
}

const TOKEN_KEY = "doors-native-push-token"

function plugin(): PushPlugin | null {
  return isNativeApp() ? capacitor()?.Plugins?.PushNotifications ?? null : null
}

/** Asks Android for permission if needed, then saves this phone's token for the signed-in person. */
export async function registerNativePush(): Promise<{ ok: boolean; error?: string }> {
  const push = plugin()
  if (!push) return { ok: false, error: "not-native" }
  try {
    let status = await push.checkPermissions()
    if (status.receive !== "granted") status = await push.requestPermissions()
    if (status.receive !== "granted") return { ok: false, error: "denied" }
    return await new Promise((resolve) => {
      const timer = window.setTimeout(() => resolve({ ok: false, error: "timeout" }), 15_000)
      void push.addListener("registration", async (payload) => {
        window.clearTimeout(timer)
        const token = payload.value ?? ""
        const saved = token ? await saveDeviceToken(token) : { ok: false }
        if (saved.ok) { try { window.localStorage.setItem(TOKEN_KEY, token) } catch { /* storage unavailable */ } }
        resolve({ ok: saved.ok })
      })
      void push.addListener("registrationError", (payload) => {
        window.clearTimeout(timer)
        console.error("[push] native registration failed", payload.error)
        resolve({ ok: false, error: "registration" })
      })
      void push.register()
    })
  } catch (error) {
    console.error("[push] native push crashed", error)
    return { ok: false, error: "crashed" }
  }
}

/** On sign-out: stop sending the signed-out person's alarms to this phone. */
export async function forgetNativePush(): Promise<void> {
  if (!isNativeApp()) return
  try {
    const token = window.localStorage.getItem(TOKEN_KEY)
    if (!token) return
    await removeDeviceToken(token)
    window.localStorage.removeItem(TOKEN_KEY)
  } catch { /* best effort */ }
}
