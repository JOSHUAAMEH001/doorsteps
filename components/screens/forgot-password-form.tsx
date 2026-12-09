"use client"

import { useRef, useState, type FormEvent } from "react"
import { AuthAlert, AuthButton, AuthField, AuthPage, rise } from "@/components/auth/auth-ui"
import { createClient as createSupabaseClient } from "@supabase/supabase-js"
import { RECOVERY_FLAG } from "@/lib/auth-recovery"

const confirmation = "If that email exists, a reset link has been sent. Check your inbox and spam folder."

export function ForgotPasswordForm({ initialEmail }: { initialEmail: string }) {
  const [email, setEmail] = useState(initialEmail)
  const [locked, setLocked] = useState(Boolean(initialEmail))
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState("")
  const [messageType, setMessageType] = useState<"error" | "success">("success")
  const [sent, setSent] = useState(false)
  const requestInFlight = useRef(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (requestInFlight.current) return

    requestInFlight.current = true
    setLoading(true)
    setMessage("")
    setSent(false)

    try {
      // Implicit flow on purpose: the link then carries its own one-time session, so it works
      // on ANY device or browser (e.g. opened from the Gmail app on a phone). The default PKCE
      // flow only works in the exact browser that requested the email.
      const recovery = createSupabaseClient(process.env.NEXT_PUBLIC_APP_SUPABASE_URL!, process.env.NEXT_PUBLIC_APP_SUPABASE_PUBLISHABLE_KEY!, {
        auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      })
      const { error } = await recovery.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/reset-password`,
      })
      // If Supabase falls back to the Site URL (redirect URL not allow-listed), the home page
      // uses this marker to forward the recovery code to /reset-password instead of the splash.
      try { window.localStorage.setItem(RECOVERY_FLAG, String(Date.now())) } catch { /* storage unavailable */ }

      if (error) {
        const { code, status } = error as { code?: string; status?: number }
        setMessageType("error")
        setMessage(code === "over_email_send_rate_limit" || status === 429
          ? "Too many requests. Please wait a moment before trying again."
          : "We couldn't send a reset link right now. Please try again.")
        return
      }

      setMessageType("success")
      setMessage(confirmation)
      setSent(true)
    } catch {
      setMessageType("error")
      setMessage("We couldn't send a reset link right now. Please try again.")
    } finally {
      requestInFlight.current = false
      setLoading(false)
    }
  }

  return (
    <AuthPage
      title="Forgot password?"
      subtitle="Enter your email and we'll send you a secure reset link."
      footer={<a href="/?auth=login" className="block rounded-sm text-center text-sm font-semibold text-brand transition hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">Back to login</a>}
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <AuthField
          className="doors-rise"
          style={rise(3)}
          label="Email address"
          required
          type="email"
          value={email}
          onChange={(event) => { setEmail(event.target.value); setMessage(""); setSent(false) }}
          readOnly={locked}
          autoComplete="email"
        />
        {locked ? (
          <p className="-mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs text-muted-foreground" aria-live="polite">
            <span>Sending reset link to <strong className="font-semibold text-foreground">{email}</strong></span>
            <button
              type="button"
              onClick={() => { setLocked(false); setMessage(""); setSent(false) }}
              className="rounded-sm font-semibold text-brand underline-offset-4 transition hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              Not this account? Switch email
            </button>
          </p>
        ) : null}
        {message ? <AuthAlert tone={messageType}>{message}</AuthAlert> : null}
        {sent ? <p className="-mt-3 text-xs leading-relaxed text-muted-foreground">Can&apos;t find our email? Please check your spam or junk folder too.</p> : null}
        <div className="doors-rise" style={rise(4)}>
          <AuthButton type="submit" busy={loading} busyLabel="Sending reset link..." disabled={sent}>
            {sent ? "Reset link sent" : "Send reset link"}
          </AuthButton>
        </div>
      </form>
    </AuthPage>
  )
}
