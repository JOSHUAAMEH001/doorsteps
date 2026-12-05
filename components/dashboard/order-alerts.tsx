"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { BellRing, Volume2, VolumeX } from "lucide-react"
import { alarmSupported, audioReady, keepScreenAwake, startAlarm, stopAlarm, testChirp, unlockAudio } from "@/lib/order-alarm"
import { cn } from "@/lib/utils"

/**
 * In-app order alarm for the vendor and rider panels.
 *
 * It does not fetch anything itself: the panel passes the ids of its waiting orders (pending
 * orders for a vendor, open delivery requests for a rider) from the polling it already does.
 *  - The ids present when the panel first loads are remembered and never ring.
 *  - A new id rings once. It stops when the order is handled (it leaves the list, or the panel
 *    calls handled()), on Silence, or after 60 s at most.
 *  - Alerts stay off until the person taps "Turn on order alerts" (browsers need a tap before
 *    they allow sound). The choice and the mute switch are remembered on this device.
 */

const ON_KEY = "doors-order-alerts"
const MUTE_KEY = "doors-order-alerts-muted"
const MAX_RING_MS = 60_000

function readFlag(key: string, value: string) {
  try { return window.localStorage.getItem(key) === value } catch { return false }
}
function writeFlag(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  } catch { /* storage unavailable: the choice lasts for this visit only */ }
}

export type OrderAlarm = {
  supported: boolean
  enabled: boolean
  muted: boolean
  soundReady: boolean
  ringing: string[]
  turnOn: () => void
  toggleMute: () => void
  silence: () => void
  handled: (id: string) => void
}

/**
 * @param ids        waiting item ids from the latest successful load (orders, requests or notifications)
 * @param ready      true only when `ids` comes from a successful load (never on an error)
 * @param active     false in admin preview: nothing rings
 * @param silentIds  ids that are tracked but must not ring (e.g. requests while a rider is offline)
 */
export function useOrderAlarm({ ids, ready, active, silentIds = [] }: { ids: string[]; ready: boolean; active: boolean; silentIds?: string[] }): OrderAlarm {
  const [supported, setSupported] = useState(false)
  const [enabled, setEnabled] = useState(false)
  const [muted, setMuted] = useState(false)
  const [soundReady, setSoundReady] = useState(false)
  const [ringing, setRinging] = useState<string[]>([])
  const seen = useRef<Set<string> | null>(null)
  const idsKey = ids.join(",")
  const silentKey = silentIds.join(",")

  // Saved choices are read in the browser only (no localStorage on the server).
  useEffect(() => {
    const t = window.setTimeout(() => {
      setSupported(alarmSupported())
      setEnabled(readFlag(ON_KEY, "on"))
      setMuted(readFlag(MUTE_KEY, "1"))
      setSoundReady(audioReady())
    }, 0)
    return () => window.clearTimeout(t)
  }, [])

  // After a reload the browser needs one more tap before it allows sound again.
  useEffect(() => {
    if (!enabled || soundReady) return
    const onTap = () => { void unlockAudio().then((ok) => { if (ok) setSoundReady(true) }) }
    window.addEventListener("pointerdown", onTap, { passive: true })
    window.addEventListener("keydown", onTap)
    return () => {
      window.removeEventListener("pointerdown", onTap)
      window.removeEventListener("keydown", onTap)
    }
  }, [enabled, soundReady])

  // Detect new waiting orders. Orders already there on first load never ring.
  useEffect(() => {
    if (!ready) return
    const current = idsKey ? idsKey.split(",") : []
    if (seen.current === null) {
      seen.current = new Set(current)
      return
    }
    const silent = new Set(silentKey ? silentKey.split(",") : [])
    const fresh = current.filter((id) => !seen.current!.has(id))
    fresh.forEach((id) => seen.current!.add(id))
    const loud = fresh.filter((id) => !silent.has(id))
    const present = new Set(current)
    const update = (prev: string[]) => {
      // Drop items that are no longer waiting (accepted, rejected, taken by someone else, read…).
      const kept = prev.filter((id) => present.has(id))
      const next = active && enabled && !muted ? [...kept, ...loud] : kept
      return next.length === prev.length && next.every((id, i) => id === prev[i]) ? prev : next
    }
    setRinging(update)
  }, [idsKey, silentKey, ready, active, enabled, muted])

  // Drive the sound/vibration from the ringing list, and cap each ring at 60 s.
  const ringingKey = ringing.join(",")
  useEffect(() => {
    if (!ringingKey) { stopAlarm(); return }
    startAlarm()
    const cap = window.setTimeout(() => setRinging([]), MAX_RING_MS)
    return () => window.clearTimeout(cap)
  }, [ringingKey])

  // Never leave an alarm running when the panel closes.
  useEffect(() => () => stopAlarm(), [])

  // Keep the screen on while alerts are on and this panel is open (if the browser supports it).
  useEffect(() => {
    if (!enabled || !active) return
    return keepScreenAwake()
  }, [enabled, active])

  const turnOn = useCallback(() => {
    writeFlag(ON_KEY, "on")
    writeFlag(MUTE_KEY, null)
    setEnabled(true)
    setMuted(false)
    void unlockAudio().then((ok) => {
      setSoundReady(ok)
      testChirp()
    })
  }, [])

  const toggleMute = useCallback(() => {
    const next = !muted
    writeFlag(MUTE_KEY, next ? "1" : null)
    setMuted(next)
    if (next) setRinging([])
    void unlockAudio().then((ok) => { if (ok) setSoundReady(true) })
  }, [muted])

  const silence = useCallback(() => setRinging([]), [])
  const handled = useCallback((id: string) => setRinging((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev)), [])

  return { supported, enabled, muted, soundReady, ringing, turnOn, toggleMute, silence, handled }
}

/** "Turn on order alerts" card, or the on/mute row once alerts are on. */
export function OrderAlertsControl({ alarm, what }: { alarm: OrderAlarm; what: string }) {
  if (!alarm.supported) return null
  if (!alarm.enabled) {
    return (
      <div className="flex flex-col gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800"><BellRing aria-hidden="true" className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-extrabold text-amber-950">Turn on order alerts</p>
          <p className="text-xs text-amber-900">Rings loudly and vibrates when {what} arrives while DOORS is open on this phone.</p>
        </div>
        <button type="button" onClick={alarm.turnOn} className="min-h-11 shrink-0 rounded-xl bg-amber-500 px-4 text-sm font-extrabold text-white shadow-sm active:scale-[0.98]">Turn on order alerts</button>
      </div>
    )
  }
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-border bg-card px-4 py-2.5">
      {alarm.muted ? <VolumeX aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" /> : <Volume2 aria-hidden="true" className="size-5 shrink-0 text-emerald-600" />}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-foreground">{alarm.muted ? "Order alerts muted" : "Order alerts on"}</p>
        <p className="text-[11px] text-muted-foreground">{alarm.muted ? "New orders still show here, without sound." : alarm.soundReady ? "Keep DOORS open to hear new orders." : "Tap anywhere once to allow sound."}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={!alarm.muted}
        aria-label={alarm.muted ? "Unmute order alerts" : "Mute order alerts"}
        onClick={alarm.toggleMute}
        className={cn("min-h-11 shrink-0 rounded-xl px-3 text-sm font-bold", alarm.muted ? "bg-brand text-brand-foreground" : "border border-border bg-background text-foreground")}
      >
        {alarm.muted ? "Unmute" : "Mute"}
      </button>
    </div>
  )
}

/** Full-width banner with a big Silence button while the alarm rings. */
export function OrderAlarmBanner({ alarm, label }: { alarm: OrderAlarm; label: string }) {
  if (!alarm.ringing.length) return null
  return (
    <div role="alert" className="fixed inset-x-0 top-0 z-[85] flex justify-center px-3 pt-[calc(env(safe-area-inset-top)+0.5rem)]">
      <div className="flex w-full max-w-xl items-center gap-3 rounded-2xl bg-red-600 p-3 text-white shadow-2xl ring-4 ring-red-300/60 motion-safe:animate-pulse">
        <BellRing aria-hidden="true" className="size-6 shrink-0" />
        <p className="line-clamp-2 min-w-0 flex-1 text-sm font-extrabold">{label}</p>
        <button type="button" onClick={alarm.silence} className="min-h-11 shrink-0 rounded-xl bg-white px-4 text-sm font-extrabold text-red-700">Silence</button>
      </div>
    </div>
  )
}
