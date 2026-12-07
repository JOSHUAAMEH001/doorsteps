"use client"

import { useCallback, useEffect, useState } from "react"

/**
 * The DOORS Android app is a shell around this website. The website itself updates for everyone
 * the moment it is deployed; only the shell (launch screen, icon, alarm channel, permissions)
 * needs a new APK. /app-version.json (published together with the APK) says what the newest
 * shell is, and the app announces which one it is in its user agent ("DOORSApp/<code> (<name>)").
 */
export type AppRelease = { versionCode: number; versionName: string; apkUrl: string; notes?: string }

const UA_PATTERN = /DOORSApp\/(\d+)(?:\s\(([^)]+)\))?/

/** The shell the person is running, or null in a normal browser. */
export function installedApp(): { versionCode: number; versionName: string } | null {
  if (typeof navigator === "undefined") return null
  const match = UA_PATTERN.exec(navigator.userAgent)
  return match ? { versionCode: Number(match[1]), versionName: match[2] ?? match[1] } : null
}

function isRelease(value: unknown): value is AppRelease {
  const v = value as Partial<AppRelease> | null
  return Boolean(v && Number.isInteger(v.versionCode) && typeof v.versionName === "string" && typeof v.apkUrl === "string" && v.apkUrl.startsWith("/"))
}

/** Newest published shell, or null when none is published (or the network is down). */
export async function fetchRelease(): Promise<AppRelease | null> {
  try {
    const res = await fetch("/app-version.json", { cache: "no-store" })
    if (!res.ok) return null
    const data: unknown = await res.json()
    return isRelease(data) ? data : null
  } catch {
    return null
  }
}

export function useAppRelease() {
  const [release, setRelease] = useState<AppRelease | null>(null)
  const [checked, setChecked] = useState(false)
  const [checking, setChecking] = useState(false)

  const check = useCallback(async () => {
    setChecking(true)
    setRelease(await fetchRelease())
    setChecked(true)
    setChecking(false)
  }, [])

  useEffect(() => { void check() }, [check])
  return { release, checked, checking, check }
}
