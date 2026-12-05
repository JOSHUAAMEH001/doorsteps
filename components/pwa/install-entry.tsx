"use client"

import { useState } from "react"
import { Download, Share, SquarePlus } from "lucide-react"
import { promptInstall, useInstallState } from "@/lib/pwa-install"
import { cn } from "@/lib/utils"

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
