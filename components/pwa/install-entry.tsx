"use client"

import { canUpdateInApp, updateInApp } from "@/lib/native-update"
import { useEffect, useState, type ReactNode } from "react"
import { Download, RefreshCw, Share, SquarePlus } from "lucide-react"
import { installedApp, useAppRelease } from "@/lib/app-release"
import { promptInstall, useInstallState } from "@/lib/pwa-install"
import { cn } from "@/lib/utils"

/** One entry button in the same four looks the install entry has always had. */
function EntryButton({ variant, className, onClick, disabled, icon, label, hint }: {
  variant: "row" | "dark" | "button" | "menu"
  className?: string
  onClick: () => void
  disabled?: boolean
  icon: ReactNode
  label: string
  hint?: string
}) {
  const text = (
    <span className="flex min-w-0 flex-col">
      <span>{label}</span>
      {hint ? <span className="text-xs font-medium text-muted-foreground">{hint}</span> : null}
    </span>
  )
  if (variant === "row") {
    return (
      <button type="button" onClick={onClick} disabled={disabled} className={cn("flex min-h-12 w-full items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-left text-sm font-bold text-foreground transition-colors active:bg-secondary disabled:opacity-60", className)}>
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">{icon}</span>
        {text}
      </button>
    )
  }
  if (variant === "menu") {
    return (
      <button type="button" onClick={onClick} disabled={disabled} className={cn("flex min-h-11 items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-60", className)}>
        {icon}
        {text}
      </button>
    )
  }
  if (variant === "dark") {
    return (
      <button type="button" onClick={onClick} disabled={disabled} className={cn("flex min-h-11 items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-white/85 hover:bg-white/10 hover:text-white disabled:opacity-60", className)}>
        {icon}
        {text}
      </button>
    )
  }
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={cn("flex min-h-12 w-full items-center gap-2 rounded-2xl border border-border bg-background px-4 text-sm font-bold text-foreground disabled:opacity-60", className)}>
      {icon}
      {text}
    </button>
  )
}

/**
 * Inside the DOORS Android app: "Check for updates" (or "Update DOORS" when a newer app is
 * published). In an Android browser: a one-tap download of the Android app, but only once an
 * app is actually published. Nothing otherwise.
 */
function AppEntry({ variant, className, inApp }: { variant: "row" | "dark" | "button" | "menu"; className?: string; inApp: boolean }) {
  const { release, checked, checking, check } = useAppRelease()
  const mine = installedApp()
  const [progress, setProgress] = useState<number | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const newer = Boolean(release && (!mine || release.versionCode > mine.versionCode))

  if (!inApp) {
    if (!release) return null
    return <EntryButton variant={variant} className={className} onClick={() => { window.location.href = release.apkUrl }} icon={<Download aria-hidden="true" className="size-5" />} label="Get the DOORS Android app" />
  }

  const icon = <RefreshCw aria-hidden="true" className={cn("size-5", checking && "animate-spin")} />
  if (newer && release) {
    const start = async () => {
      if (!canUpdateInApp()) { window.location.href = release.apkUrl; return } // older app: browser download
      setProgress(0)
      const result = await updateInApp(release.apkUrl, setProgress)
      setProgress(null)
      setNote(result === "needs-permission" ? "Allow DOORS to install apps, go back, then tap Update again." : result === "failed" ? "Update failed. Check your connection and try again." : "Tap Install on the next screen.")
    }
    return (
      <EntryButton
        variant={variant}
        className={className}
        onClick={() => void start()}
        disabled={progress !== null}
        icon={icon}
        label={progress !== null ? `Downloading… ${progress}%` : `Update DOORS to version ${release.versionName}`}
        hint={note ?? release.notes}
      />
    )
  }
  return (
    <EntryButton
      variant={variant}
      className={className}
      onClick={() => void check()}
      disabled={checking}
      icon={icon}
      label={checking ? "Checking…" : "Check for updates"}
      hint={checked && !checking ? (release ? "You have the latest version" : "Couldn't check right now. Try again later.") : mine ? `Version ${mine.versionName}` : undefined}
    />
  )
}

/**
 * Permanent "Install DOORS" entry (login, profile, menus, rider/vendor/admin panels).
 *  - When the browser offers its own install prompt (beforeinstallprompt), it is ONE button
 *    that opens that prompt directly. No instructions.
 *  - iPhone/iPad Safari has no install API, so it shows one compact line: Share → Add to Home
 *    Screen.
 *  - Anywhere else (no install prompt available) and once DOORS is installed: nothing.
 * Never a fake install button. Not affected by the pop-up's "Not now".
 */
export function InstallEntry({ variant, className }: { variant: "row" | "dark" | "button" | "menu"; className?: string }) {
  const state = useInstallState()
  const [busy, setBusy] = useState(false)
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const { release: publishedApp } = useAppRelease()
  // The phone app is its own app: no web "Install" there, just updates. Android browsers are
  // offered the phone app instead of the web install.
  if (mounted && installedApp()) return <AppEntry variant={variant} className={className} inApp />
  if (mounted && publishedApp && state.android && !state.installed && state.platform === "android") return <AppEntry variant={variant} className={className} inApp={false} />
  if (state.installed) return null

  if (!state.canPrompt) {
    if (!state.iosSafari) return null
    return (
      <p className={cn(
        "flex flex-wrap items-center gap-x-1 gap-y-0.5 text-xs leading-snug",
        variant === "dark" ? "px-3 py-2 text-white/80" : variant === "menu" ? "px-3 py-2 text-muted-foreground" : "rounded-2xl border border-border bg-card px-4 py-3 text-muted-foreground",
        className,
      )}>
        <span className="font-semibold">Install DOORS:</span> tap <Share aria-label="Share" className="inline size-3.5" /> Share, then <SquarePlus aria-hidden="true" className="inline size-3.5" /> Add to Home Screen.
      </p>
    )
  }

  async function onClick() {
    setBusy(true)
    await promptInstall()
    setBusy(false)
  }

  const label = busy ? "Opening…" : "Install DOORS"
  const icon = <Download aria-hidden="true" className={variant === "dark" ? "size-[18px]" : "size-5"} />

  if (variant === "row") {
    return (
      <button type="button" onClick={() => void onClick()} disabled={busy} className={cn("flex min-h-12 w-full items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-left text-sm font-bold text-foreground transition-colors active:bg-secondary disabled:opacity-60", className)}>
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">{icon}</span>
        {label}
      </button>
    )
  }
  if (variant === "menu") {
    return (
      <button type="button" onClick={() => void onClick()} disabled={busy} className={cn("flex min-h-11 items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-60", className)}>
        {icon}
        {label}
      </button>
    )
  }
  if (variant === "dark") {
    return (
      <button type="button" onClick={() => void onClick()} disabled={busy} className={cn("flex min-h-11 items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-white/85 hover:bg-white/10 hover:text-white disabled:opacity-60", className)}>
        {icon}
        {label}
      </button>
    )
  }
  return (
    <button type="button" onClick={() => void onClick()} disabled={busy} className={cn("flex min-h-12 w-full items-center gap-2 rounded-2xl border border-border bg-background px-4 text-sm font-bold text-foreground disabled:opacity-60", className)}>
      {icon}
      {label}
    </button>
  )
}
