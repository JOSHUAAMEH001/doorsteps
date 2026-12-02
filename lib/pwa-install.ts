"use client"

import { useSyncExternalStore } from "react"

/**
 * One shared place for installing DOORS as an app.
 *
 * Browsers fire `beforeinstallprompt` once per page load. It is captured here, at module load,
 * so it is never lost when a screen or component remounts. The pop-up prompt and every
 * permanent "Install DOORS" entry read from this store.
 */

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> }

export type InstallPlatform = "ios" | "in-app" | "android" | "other"

export type InstallState = {
  /** Already running as an installed app: hide every install UI. */
  installed: boolean
  /** The browser's own install prompt is available right now. */
  canPrompt: boolean
  platform: InstallPlatform
  /** Android phone (affects the wording of manual steps / "Open in Chrome"). */
  android: boolean
}

let deferred: InstallEvent | null = null
let installed = false
const listeners = new Set<() => void>()
let snapshot: InstallState = { installed: false, canPrompt: false, platform: "other", android: false }
const serverSnapshot: InstallState = { installed: false, canPrompt: false, platform: "other", android: false }

function detectInstalled() {
  if (typeof window === "undefined") return false
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

/** In-app browsers (WhatsApp, Instagram, Facebook, …) cannot install web apps. */
function detectInApp(ua: string) {
  return /FBAN|FBAV|FB_IAB|FBIOS|Instagram|WhatsApp|Line\/|Snapchat|Twitter|MicroMessenger|; wv\)/i.test(ua)
}

function detectPlatform(): Pick<InstallState, "platform" | "android"> {
  if (typeof navigator === "undefined") return { platform: "other", android: false }
  const ua = navigator.userAgent
  const android = /Android/i.test(ua)
  if (detectInApp(ua)) return { platform: "in-app", android }
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return { platform: "ios", android: false }
  return { platform: android ? "android" : "other", android }
}

function update() {
  snapshot = { installed: installed || detectInstalled(), canPrompt: Boolean(deferred), ...detectPlatform() }
  listeners.forEach((l) => l())
}

if (typeof window !== "undefined") {
  installed = detectInstalled()
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault() // keep it for our own, better-timed prompt and the Install entries
    deferred = e as InstallEvent
    update()
  })
  window.addEventListener("appinstalled", () => {
    deferred = null
    installed = true
    update()
  })
  window.matchMedia?.("(display-mode: standalone)").addEventListener?.("change", update)
  update()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useInstallState(): InstallState {
  return useSyncExternalStore(subscribe, () => snapshot, () => serverSnapshot)
}

/** Opens the browser's own install prompt. Only call when `canPrompt` is true. */
export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const event = deferred
  if (!event) return "unavailable"
  try {
    await event.prompt()
    const choice = await event.userChoice
    // An install event can be used only once.
    deferred = null
    update()
    return choice.outcome
  } catch {
    deferred = null
    update()
    return "unavailable"
  }
}

/** Ensures this module (and its event listener) is loaded as early as possible. */
export function initInstallCapture() {
  return snapshot
}
