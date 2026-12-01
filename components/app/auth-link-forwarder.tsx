"use client"

import { useEffect } from "react"
import { hasPendingRecovery } from "@/lib/auth-recovery"

/**
 * Auth emails can land on "/" (Supabase falls back to the Site URL when a redirect URL
 * isn't allow-listed). Forward password-recovery links to the reset page and sign-up
 * confirmations to the callback, instead of showing the splash/sign-up screen or the
 * public landing page. Runs in the browser because the #fragment never reaches the server.
 */
export function useForwardAuthLinks() {
  useEffect(() => {
    const url = new URL(window.location.href)
    const hash = new URLSearchParams(url.hash.replace(/^#/, ""))
    const code = url.searchParams.get("code")
    const isRecovery = hash.get("type") === "recovery" || url.searchParams.get("type") === "recovery"
    // Error params on "/" only ever come from Supabase email links (expired / already used).
    // Send them to a page that explains it, instead of silently showing the splash screen.
    const linkError = Boolean(url.searchParams.get("error_code") || hash.get("error_code"))
    if (isRecovery || linkError || (code && hasPendingRecovery())) {
      window.location.replace(`/reset-password${url.search}${url.hash}`)
    } else if (code) {
      window.location.replace(`/auth/callback?code=${encodeURIComponent(code)}`)
    }
  }, [])
}

/** Same forwarding as a component, for pages at "/" that don't render the app shell. */
export function AuthLinkForwarder() {
  useForwardAuthLinks()
  return null
}
