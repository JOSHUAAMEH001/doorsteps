"use client"

import { useState } from "react"
import { Download } from "lucide-react"
import { promptInstall, useInstallState } from "@/lib/pwa-install"
import { InstallHelp } from "@/components/pwa/install-help"
import { cn } from "@/lib/utils"

/**
 * Permanent "Install DOORS" entry (profile, menus, rider/vendor/admin panels). Always works:
 * opens the browser's real install prompt when there is one, otherwise real step-by-step
 * instructions. Hidden once DOORS is installed. Not affected by the pop-up's "Not now".
 */
export function InstallEntry({ variant, className }: { variant: "row" | "dark" | "button" | "menu"; className?: string }) {
  const state = useInstallState()
  const [help, setHelp] = useState(false)
  const [busy, setBusy] = useState(false)
  if (state.installed) return null

  async function onClick() {
    if (state.canPrompt) {
      setBusy(true)
      const outcome = await promptInstall()
      setBusy(false)
      // Prompt not available after all (used up or blocked): show the manual steps instead.
      if (outcome === "unavailable") setHelp(true)
      return
    }
    setHelp(true)
  }

  const label = busy ? "Opening…" : "Install DOORS"
  const icon = <Download aria-hidden="true" className={variant === "dark" ? "size-[18px]" : "size-5"} />

  return (
    <>
      {variant === "row" ? (
        <button type="button" onClick={() => void onClick()} disabled={busy} className={cn("flex w-full items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3.5 text-left transition-colors active:bg-secondary disabled:opacity-60", className)}>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">{icon}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold text-foreground">{label}</span>
            <span className="block text-xs text-muted-foreground">Add DOORS to your home screen</span>
          </span>
        </button>
      ) : variant === "menu" ? (
        <button type="button" onClick={() => void onClick()} disabled={busy} className={cn("flex min-h-11 items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-60", className)}>
          {icon}
          {label}
        </button>
      ) : variant === "dark" ? (
        <button type="button" onClick={() => void onClick()} disabled={busy} className={cn("flex min-h-11 items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-white/85 hover:bg-white/10 hover:text-white disabled:opacity-60", className)}>
          {icon}
          {label}
        </button>
      ) : (
        <button type="button" onClick={() => void onClick()} disabled={busy} className={cn("flex min-h-12 w-full items-center gap-2 rounded-2xl border border-border bg-background px-4 text-sm font-bold text-foreground disabled:opacity-60", className)}>
          {icon}
          {label}
        </button>
      )}
      {help ? <InstallHelp state={state} onClose={() => setHelp(false)} /> : null}
    </>
  )
}
