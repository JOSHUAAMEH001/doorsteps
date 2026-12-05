"use client"

/**
 * Loud, repeating order alarm for the vendor and rider panels.
 *
 * - The tone is generated with the Web Audio API (no audio file, no dependency).
 * - Browsers only allow sound after the person has tapped the page, so the audio context is
 *   created/resumed from a tap (unlockAudio) and the alarm simply stays silent until then.
 * - Vibration uses navigator.vibrate where it exists (Android Chrome). iPhones ignore it.
 * - Every call is wrapped so an unsupported browser never throws into the order screens.
 */

type AudioCtor = typeof AudioContext

let ctx: AudioContext | null = null
let master: GainNode | null = null
let toneTimer: number | null = null
let buzzTimer: number | null = null

const VIBRATE_PATTERN = [500, 200, 500, 200, 500, 200, 500]
const CYCLE_MS = 1600 // one burst of four beeps, then a short gap
const BUZZ_EVERY_MS = 3200 // the vibration pattern lasts 2.9 s

function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null
  try {
    if (!ctx) {
      const Ctor: AudioCtor | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext
      if (!Ctor) return null
      ctx = new Ctor()
    }
    return ctx
  } catch {
    return null
  }
}

export function alarmSupported() {
  if (typeof window === "undefined") return false
  return Boolean(window.AudioContext || (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext || typeof navigator.vibrate === "function")
}

/** True once the browser lets this page play sound (after a tap). */
export function audioReady() {
  return ctx?.state === "running"
}

/** Call from a tap/click. Creates or resumes the audio context so later alarms can sound. */
export function unlockAudio(): Promise<boolean> {
  const c = getContext()
  if (!c) return Promise.resolve(false)
  try {
    // A silent one-sample buffer also "unlocks" audio on older iPhones.
    const buffer = c.createBuffer(1, 1, 22050)
    const source = c.createBufferSource()
    source.buffer = buffer
    source.connect(c.destination)
    source.start(0)
  } catch { /* ignore */ }
  if (c.state === "running") return Promise.resolve(true)
  return c.resume().then(() => c.state === "running").catch(() => false)
}

function beep(c: AudioContext, out: AudioNode, freq: number, at: number, length: number) {
  const osc = c.createOscillator()
  const gain = c.createGain()
  osc.type = "square"
  osc.frequency.setValueAtTime(freq, at)
  gain.gain.setValueAtTime(0.0001, at)
  gain.gain.exponentialRampToValueAtTime(0.9, at + 0.01)
  gain.gain.setValueAtTime(0.9, at + length - 0.02)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
  osc.connect(gain)
  gain.connect(out)
  osc.start(at)
  osc.stop(at + length + 0.02)
}

function playBurst(beeps = 4) {
  const c = ctx
  if (!c || c.state !== "running") return
  try {
    if (!master) {
      // A compressor keeps the square wave loud without harsh clipping.
      const comp = c.createDynamicsCompressor()
      comp.threshold.value = -10
      comp.ratio.value = 4
      master = c.createGain()
      master.gain.value = 1
      master.connect(comp)
      comp.connect(c.destination)
    }
    const t = c.currentTime + 0.02
    for (let i = 0; i < beeps; i++) beep(c, master, i % 2 === 0 ? 988 : 1319, t + i * 0.2, 0.16)
  } catch { /* ignore */ }
}

/** True once the person has tapped/typed on this page (where the browser can tell us). */
export function hasUserActivation(): boolean {
  if (typeof navigator === "undefined") return false
  const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation
  return Boolean(ua?.hasBeenActive)
}

function vibrate(pattern: number | number[]) {
  // Browsers refuse vibration before the first tap; don't even ask (avoids console warnings).
  const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation
  if (ua && !ua.hasBeenActive) return
  try { navigator.vibrate?.(pattern) } catch { /* not supported */ }
}

export function isRinging() {
  return toneTimer !== null || buzzTimer !== null
}

/** Starts the repeating alarm (no-op if it is already ringing). */
export function startAlarm({ sound = true, buzz = true }: { sound?: boolean; buzz?: boolean } = {}) {
  if (typeof window === "undefined" || isRinging()) return
  if (sound) {
    playBurst()
    toneTimer = window.setInterval(() => playBurst(), CYCLE_MS)
  }
  if (buzz) {
    vibrate(VIBRATE_PATTERN)
    buzzTimer = window.setInterval(() => vibrate(VIBRATE_PATTERN), BUZZ_EVERY_MS)
  }
}

export function stopAlarm() {
  if (toneTimer !== null) window.clearInterval(toneTimer)
  if (buzzTimer !== null) window.clearInterval(buzzTimer)
  const wasRinging = isRinging()
  toneTimer = null
  buzzTimer = null
  // Cut off beeps that were already scheduled, then use a fresh output next time.
  try {
    if (master && ctx) {
      master.gain.setValueAtTime(0, ctx.currentTime)
      master.disconnect()
    }
  } catch { /* ignore */ }
  master = null
  if (wasRinging) vibrate(0)
}

/** If the alarm is already ringing (silently, before the first tap), sound it right now. */
export function kickAlarm() {
  if (!isRinging()) return
  if (toneTimer !== null) playBurst()
  if (buzzTimer !== null) vibrate(VIBRATE_PATTERN)
}

/* ---------------------------------------------------------------------------
 * Screen Wake Lock: keep the screen on while alerts are on and a panel is open.
 * ------------------------------------------------------------------------- */

type WakeLockSentinelLike = { release: () => Promise<void>; released?: boolean }
type WakeLockLike = { request: (type: "screen") => Promise<WakeLockSentinelLike> }

export function keepScreenAwake(): () => void {
  if (typeof document === "undefined") return () => {}
  const wakeLock = (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock
  if (!wakeLock) return () => {} // unsupported: the screen follows the phone's normal timeout
  let sentinel: WakeLockSentinelLike | null = null
  let stopped = false
  const request = () => {
    if (stopped || document.visibilityState !== "visible") return
    wakeLock.request("screen").then((s) => {
      if (stopped) void s.release().catch(() => {})
      else sentinel = s
    }).catch(() => { /* denied (battery saver, not visible…): fail silently */ })
  }
  // The browser drops the lock whenever the page is hidden; take it again on return.
  const onVisible = () => { if (document.visibilityState === "visible" && (!sentinel || sentinel.released)) request() }
  request()
  document.addEventListener("visibilitychange", onVisible)
  return () => {
    stopped = true
    document.removeEventListener("visibilitychange", onVisible)
    if (sentinel) void sentinel.release().catch(() => {})
    sentinel = null
  }
}
