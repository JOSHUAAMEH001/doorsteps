"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import useSWR from "swr"
import { BellOff, BellRing, LoaderCircle } from "lucide-react"
import { getCurrentProfile } from "@/app/actions/roles"
import { isNativeApp, registerNativePush } from "@/lib/native-push"
import { enablePush, getPushPermission, getPushPlatform, registerThisDevice, type PushPermission, type PushPlatform } from "@/lib/push-client"

/**
 * Phone notifications for vendors, riders and admins. They can't work without them, so
 * there is no way to turn them off here (logging out still removes this device).
 *
 *  - Permission granted: this device is registered again silently on every app open and
 *    every login (no prompt, no button), so a device the server switched off comes back.
 *  - Never asked: one line of reason and one "Allow notifications" button.
 *  - Blocked by the browser: a banner that can't be dismissed, with the shortest fix for this
 *    phone. It disappears by itself once notifications work.
 *
 * `showUi` is false outside the vendor/rider/admin panels: registration still happens, but
 * nothing is shown (customer screens stay as they are).
 */
const STAFF = new Set(["vendor", "rider", "admin"])
const RECHECK_MS = 60_000

type View = "hidden" | "ask" | "asking" | "blocked" | "needs-install" | "unsupported" | "failed"

export function StaffPushGuard({ showUi }: { showUi: boolean }) {
  const { data } = useSWR("current-profile", getCurrentProfile)
  const profile = data?.data
  if (!profile || !STAFF.has(profile.role)) return null
  // The Android app registers with Firebase instead; browser notification steps don't apply there.
  if (isNativeApp()) return <NativeGuard key={profile.id} userId={profile.id} />
  // Keyed on the account: a new login on this phone starts fresh and registers again.
  return <Guard key={profile.id} userId={profile.id} showUi={showUi} />
}

// Shared by every mounted guard (splash, then panel…): one silent registration per account
// per minute. A reload or a new login starts with an empty value, so it registers again.
let lastRegistered: { userId: string; at: number } | null = null

function Guard({ userId, showUi }: { userId: string; showUi: boolean }) {
  const [view, setView] = useState<View>("hidden")
  const [permission, setPermission] = useState<PushPermission | null>(null)
  const busy = useRef(false)

  const check = useCallback(async (force = false) => {
    if (busy.current) return
    const p = getPushPermission()
    setPermission(p)
    if (p === "denied") { setView("blocked"); return }
    if (p === "default") { setView((v) => (v === "asking" ? v : "ask")); return }
    if (p === "needs-install" || p === "unsupported") { setView(p); return }
    // Granted: (re)register silently. Not more than once a minute unless forced.
    if (!force && lastRegistered?.userId === userId && Date.now() - lastRegistered.at < RECHECK_MS) { setView("hidden"); return }
    busy.current = true
    try {
      const result = await registerThisDevice()
      if (result.ok) { lastRegistered = { userId, at: Date.now() }; setView("hidden") }
      else { console.error("[push] silent registration failed:", result.error); setView("failed") }
    } finally {
      busy.current = false
    }
  }, [userId])

  useEffect(() => {
    const t = window.setTimeout(() => void check(), 0)
    const onFocus = () => void check()
    const onVisible = () => { if (document.visibilityState === "visible") void check() }
    window.addEventListener("focus", onFocus)
    document.addEventListener("visibilitychange", onVisible)
    // Fixing it in the browser's settings fires a permission change in most browsers.
    let status: PermissionStatus | null = null
    const onChange = () => void check(true)
    navigator.permissions?.query({ name: "notifications" as PermissionName }).then((s) => { status = s; s.addEventListener("change", onChange) }).catch(() => {})
    return () => {
      window.clearTimeout(t)
      window.removeEventListener("focus", onFocus)
      document.removeEventListener("visibilitychange", onVisible)
      status?.removeEventListener("change", onChange)
    }
  }, [check])

  async function allow() {
    setView("asking")
    const result = await enablePush()
    if (result.ok) { lastRegistered = { userId, at: Date.now() }; setView("hidden"); return }
    console.error("[push] enable failed:", result.error)
    setView("hidden")
    void check(true)
  }

  if (!showUi || view === "hidden" || permission === null) return null

  if (view === "ask" || view === "asking") {
    return (
      <div role="region" aria-label="Notifications" className="flex items-center gap-3 border-b border-amber-300 bg-amber-50 px-4 py-3">
        <BellRing aria-hidden="true" className="size-5 shrink-0 text-amber-700" />
        <p className="min-w-0 flex-1 text-sm font-semibold text-amber-950">Allow notifications so you never miss an order.</p>
        <button type="button" onClick={() => void allow()} disabled={view === "asking"} className="flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-brand px-4 text-sm font-extrabold text-brand-foreground disabled:opacity-60">
          {view === "asking" ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> : null}
          Allow notifications
        </button>
      </div>
    )
  }

  if (view === "failed") {
    return (
      <div role="alert" className="flex items-center gap-3 border-b border-red-300 bg-red-50 px-4 py-3">
        <BellOff aria-hidden="true" className="size-5 shrink-0 text-red-700" />
        <p className="min-w-0 flex-1 text-sm font-bold text-red-800">Notifications aren&apos;t working on this phone. You will miss orders.</p>
        <button type="button" onClick={() => void check(true)} className="min-h-11 shrink-0 rounded-xl bg-red-600 px-4 text-sm font-extrabold text-white">Try again</button>
      </div>
    )
  }

  return <BlockedBanner view={view} />
}

function BlockedBanner({ view }: { view: "blocked" | "needs-install" | "unsupported" }) {
  const [open, setOpen] = useState(false)
  const [platform, setPlatform] = useState<PushPlatform>("computer")
  useEffect(() => { const t = window.setTimeout(() => setPlatform(getPushPlatform()), 0); return () => window.clearTimeout(t) }, [])
  const steps = view === "needs-install" ? STEPS["iphone-browser"] : view === "unsupported" ? UNSUPPORTED : STEPS[platform]
  return (
    <div role="alert" className="border-b border-red-300 bg-red-50 px-4 py-3">
      <div className="flex items-center gap-3">
        <BellOff aria-hidden="true" className="size-5 shrink-0 text-red-700" />
        <p className="min-w-0 flex-1 text-sm font-extrabold text-red-800">
          {view === "blocked" ? "Notifications are blocked. You will miss orders." : "Notifications are off on this phone. You will miss orders."}
        </p>
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="min-h-11 shrink-0 rounded-xl bg-red-600 px-4 text-sm font-extrabold text-white">Fix this</button>
      </div>
      {open ? (
        <ol className="mt-3 list-decimal space-y-1 pl-9 text-sm font-medium text-red-900">
          {steps.map((s) => <li key={s}>{s}</li>)}
        </ol>
      ) : null}
    </div>
  )
}

const STEPS: Record<PushPlatform, string[]> = {
  "android-browser": ["Tap the icon left of the web address.", "Tap Permissions, then turn Notifications on.", "Come back to DOORS."],
  "android-app": ["Press and hold the DOORS icon, then tap App info.", "Tap Notifications and turn them on.", "Open DOORS again."],
  "iphone-app": ["Open the iPhone Settings app.", "Tap Notifications, then DOORS.", "Turn on Allow Notifications."],
  "iphone-browser": ["In Safari, tap Share, then Add to Home Screen.", "Open DOORS from your Home Screen.", "Tap Allow notifications."],
  computer: ["Click the icon left of the web address.", "Set Notifications to Allow.", "Reload DOORS."],
}
const UNSUPPORTED = ["Open DOORS in Chrome on Android, or add it to your iPhone Home Screen from Safari.", "Log in and tap Allow notifications."]

/** Android app: register this phone's Firebase token for the signed-in person (every app open and every minute-long refocus). */
function NativeGuard({ userId }: { userId: string }) {
  useEffect(() => {
    let cancelled = false
    let last = 0
    const run = () => {
      if (cancelled || document.visibilityState !== "visible" || Date.now() - last < 60_000) return
      last = Date.now()
      void registerNativePush()
    }
    run()
    document.addEventListener("visibilitychange", run)
    return () => { cancelled = true; document.removeEventListener("visibilitychange", run) }
  }, [userId])
  return null
}
