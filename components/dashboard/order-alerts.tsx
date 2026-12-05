"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { BellRing } from "lucide-react"
import { audioReady, hasUserActivation, keepScreenAwake, kickAlarm, startAlarm, stopAlarm, unlockAudio } from "@/lib/order-alarm"

/**
 * In-app order alarm for the vendor, rider and admin panels. It is always on: there is no
 * on/off or mute setting.
 *
 * It does not fetch anything itself: the panel passes the ids of its waiting items (pending
 * orders for a vendor, open delivery requests for a rider, unread alerts for an admin) from the
 * polling it already does.
 *  - The ids present when the panel first loads are remembered and never ring.
 *  - A new id rings once (never twice). It stops when the item is handled (it leaves the list,
 *    or the panel calls handled()), on Silence (only the items ringing at that moment), or after
 *    60 s of audible ringing per item.
 *  - Browsers only allow sound/vibration after a tap. The first tap anywhere unlocks it silently;
 *    until then the banner says "Tap anywhere once to allow sound." and the alarm sounds on that
 *    tap if the item is still waiting.
 */

const MAX_RING_MS = 60_000
// Old per-device settings from the earlier on/off + mute controls. Ignored and cleared so nobody
// stays muted by a stale choice.
const OLD_KEYS = ["doors-order-alerts", "doors-order-alerts-muted"]

export type OrderAlarm = {
  /** False until the browser lets this page play sound (before the first tap). */
  soundReady: boolean
  ringing: string[]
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
  const [soundReady, setSoundReady] = useState(false)
  const [ringing, setRinging] = useState<string[]>([])
  const seen = useRef<Set<string> | null>(null)
  const audibleSince = useRef(new Map<string, number>())
  const idsKey = ids.join(",")
  const silentKey = silentIds.join(",")

  // Unlock sound silently on the first tap/key anywhere (no visible control). The audio context
  // lives for the whole page, so it stays unlocked across screen changes; a reload needs one tap.
  useEffect(() => {
    try { OLD_KEYS.forEach((k) => window.localStorage.removeItem(k)) } catch { /* storage unavailable */ }
    let alive = true
    const tryUnlock = () => {
      if (audioReady()) { if (alive) setSoundReady(true); return }
      void unlockAudio().then((ok) => { if (alive && ok) setSoundReady(true) })
    }
    // Right after a login the browser may already count the login tap (Chrome, Android).
    const t = window.setTimeout(() => {
      if (audioReady()) setSoundReady(true)
      else if (hasUserActivation()) tryUnlock()
    }, 0)
    // iPhones can suspend audio when the app goes to the background: re-check on return, and
    // the next tap unlocks it again.
    const onVisible = () => { if (document.visibilityState === "visible" && alive) setSoundReady(audioReady()) }
    const opts = { capture: true, passive: true } as const
    window.addEventListener("pointerdown", tryUnlock, opts)
    window.addEventListener("touchstart", tryUnlock, opts)
    window.addEventListener("keydown", tryUnlock, opts)
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      alive = false
      window.clearTimeout(t)
      window.removeEventListener("pointerdown", tryUnlock, opts)
      window.removeEventListener("touchstart", tryUnlock, opts)
      window.removeEventListener("keydown", tryUnlock, opts)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [])

  // Detect new waiting items. Items already there on first load never ring; an id rings once.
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
    const loud = active ? fresh.filter((id) => !silent.has(id)) : []
    const present = new Set(current)
    setRinging((prev) => {
      // Drop items that are no longer waiting (accepted, rejected, taken by someone else, read…).
      const next = [...prev.filter((id) => present.has(id)), ...loud]
      return next.length === prev.length && next.every((id, i) => id === prev[i]) ? prev : next
    })
  }, [idsKey, silentKey, ready, active])

  // Drive the sound/vibration from the ringing list.
  const ringingKey = ringing.join(",")
  useEffect(() => {
    if (!ringingKey) { stopAlarm(); return }
    startAlarm()
  }, [ringingKey])

  // Sound immediately when the first tap unlocks audio while something is already waiting.
  useEffect(() => { if (soundReady) kickAlarm() }, [soundReady])

  // 60 s cap per item, counted from when it could actually be heard (after the first tap), so
  // an order that arrived before the tap still rings when the tap comes.
  useEffect(() => {
    if (!ringingKey || !soundReady) return
    const now = Date.now()
    const list = ringingKey.split(",")
    list.forEach((id) => { if (!audibleSince.current.has(id)) audibleSince.current.set(id, now) })
    const nextEnd = Math.min(...list.map((id) => (audibleSince.current.get(id) ?? now) + MAX_RING_MS))
    const timer = window.setTimeout(() => {
      const at = Date.now()
      setRinging((prev) => prev.filter((id) => (audibleSince.current.get(id) ?? at) + MAX_RING_MS > at))
    }, Math.max(0, nextEnd - now))
    return () => window.clearTimeout(timer)
  }, [ringingKey, soundReady])

  // Never leave an alarm running when the panel closes.
  useEffect(() => () => stopAlarm(), [])

  // Keep the screen on while this panel is open (where the browser supports it).
  useEffect(() => {
    if (!active) return
    return keepScreenAwake()
  }, [active])

  // Silence stops only what is ringing now; the next new item rings again.
  const silence = useCallback(() => setRinging([]), [])
  const handled = useCallback((id: string) => setRinging((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev)), [])

  return { soundReady, ringing, silence, handled }
}

/** Full-width banner with a big Silence button while the alarm rings. */
export function OrderAlarmBanner({ alarm, label }: { alarm: OrderAlarm; label: string }) {
  if (!alarm.ringing.length) return null
  return (
    <div role="alert" className="fixed inset-x-0 top-0 z-[85] flex justify-center px-3 pt-[calc(env(safe-area-inset-top)+0.5rem)]">
      <div className="flex w-full max-w-xl items-center gap-3 rounded-2xl bg-red-600 p-3 text-white shadow-2xl ring-4 ring-red-300/60 motion-safe:animate-pulse">
        <BellRing aria-hidden="true" className="size-6 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-sm font-extrabold">{label}</p>
          {alarm.soundReady ? null : <p className="text-xs font-semibold text-white/90">Tap anywhere once to allow sound.</p>}
        </div>
        <button type="button" onClick={alarm.silence} className="min-h-11 shrink-0 rounded-xl bg-white px-4 text-sm font-extrabold text-red-700">Silence</button>
      </div>
    </div>
  )
}
