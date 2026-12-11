"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import { Eye, EyeOff, LoaderCircle } from "lucide-react"
import { PASSWORD_HINT, passwordProblem } from "@/lib/password-rule"
import { AuthAlert, AuthButton, AuthField, AuthPage } from "@/components/auth/auth-ui"
import { createRecoveryClient } from "@/lib/supabase/client"
import { clearPendingRecovery } from "@/lib/auth-recovery"

function getPasswordUpdateErrorMessage(error: unknown) {
  const authError = (error ?? {}) as { code?: string; message?: string }
  const code = authError.code?.toLowerCase() ?? ""
  const message = authError.message?.toLowerCase() ?? ""

  if (code === "same_password" || message.includes("different from the old password")) {
    return "You cannot use your previous password. Enter a fresh one."
  }
  if (
    code === "weak_password" ||
    code === "password_too_short" ||
    (message.includes("password") && (message.includes("weak") || message.includes("at least") || message.includes("minimum")))
  ) {
    return PASSWORD_HINT
  }
  if (
    code === "session_not_found" ||
    code === "otp_expired" ||
    code === "invalid_token" ||
    message.includes("expired") ||
    (message.includes("token") && message.includes("invalid"))
  ) {
    return "Your reset link has expired. Request a new one to continue."
  }

  return "We couldn't update your password. Please try again or request a new reset link."
}

type RecoveryClient = ReturnType<typeof createRecoveryClient>
type LinkResult = { email: string } | { error: true }

// Dedupes the one-time code exchange if the effect runs twice (React strict mode).
const linkChecks = new Map<string, Promise<LinkResult>>()

/**
 * Verifies the recovery link in the URL and returns the account it belongs to.
 * Only a valid link counts: an existing signed-in session is never reused, otherwise the
 * reset would change the password of whichever account was already logged in.
 */
function verifyRecoveryLink(supabase: RecoveryClient, url: URL): Promise<LinkResult> {
  const hash = new URLSearchParams(url.hash.replace(/^#/, ""))
  if (url.searchParams.get("error") || url.searchParams.get("error_code") || hash.get("error") || hash.get("error_code")) {
    return Promise.resolve({ error: true })
  }

  const code = url.searchParams.get("code")
  const accessToken = hash.get("access_token")
  const refreshToken = hash.get("refresh_token")
  const key = code ?? accessToken
  if (!key) return Promise.resolve({ error: true })

  const existing = linkChecks.get(key)
  if (existing) return existing

  const check = (async (): Promise<LinkResult> => {
    const { data, error } = code
      ? await supabase.auth.exchangeCodeForSession(code)
      : hash.get("type") === "recovery" && refreshToken
        ? await supabase.auth.setSession({ access_token: accessToken!, refresh_token: refreshToken })
        : { data: { session: null }, error: true }
    const email = data.session?.user.email
    return error || !email ? { error: true } : { email }
  })()
  linkChecks.set(key, check)
  return check
}

export default function ResetPasswordPage() {
  const router = useRouter()
  const [ready, setReady] = useState<"checking" | "ready" | "expired">("checking")
  const [accountEmail, setAccountEmail] = useState("")
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [loading, setLoading] = useState(false)
  const [updated, setUpdated] = useState(false)
  const [message, setMessage] = useState("")
  const requestInFlight = useRef(false)
  const clientRef = useRef<RecoveryClient | null>(null)

  useEffect(() => {
    let active = true
    // Read the link before anything can rewrite the URL.
    const url = new URL(window.location.href)
    const supabase = clientRef.current ?? createRecoveryClient()
    clientRef.current = supabase

    verifyRecoveryLink(supabase, url)
      .then((result) => {
        // Remove one-time tokens from the address bar and history. Runs after Next.js has
        // finished its own first URL sync, otherwise it puts the hash back.
        window.setTimeout(() => router.replace(url.pathname, { scroll: false }), 50)
        clearPendingRecovery()
        if (!active) return
        if ("email" in result) {
          setAccountEmail(result.email)
          setReady("ready")
        } else {
          setReady("expired")
        }
      })
      .catch(() => { if (active) setReady("expired") })

    return () => { active = false }
  }, [router])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (requestInFlight.current) return
    { const problem = passwordProblem(password); if (problem) { setMessage(problem); return } }
    if (password !== confirm) { setMessage("Passwords do not match."); return }

    requestInFlight.current = true
    setLoading(true)
    setMessage("")
    try {
      const supabase = clientRef.current
      if (!supabase) { setReady("expired"); return }
      const { error } = await supabase.auth.updateUser({ password })
      if (error) {
        setMessage(getPasswordUpdateErrorMessage(error))
        return
      }
      // End the recovery session so the user signs in with the new password.
      await supabase.auth.signOut({ scope: "local" }).catch(() => undefined)
      setUpdated(true)
      window.setTimeout(() => { window.location.href = "/?auth=login" }, 2000)
    } catch {
      setMessage("We couldn't update your password. Request a new reset link.")
    } finally {
      requestInFlight.current = false
      setLoading(false)
    }
  }

  const eye = (shown: boolean, toggle: () => void, label: string) => (
    <button type="button" onClick={toggle} aria-label={label} aria-pressed={shown} className="inline-flex size-10 items-center justify-center rounded-xl text-muted-foreground transition hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
      {shown ? <EyeOff aria-hidden="true" className="size-5" /> : <Eye aria-hidden="true" className="size-5" />}
    </button>
  )

  return (
    <AuthPage title="Choose a new password" subtitle={ready === "ready" && !updated ? `For ${accountEmail}` : undefined}>
      {ready === "checking" ? (
        <p role="status" className="flex items-center gap-2 rounded-2xl bg-secondary px-4 py-3 text-sm font-medium text-muted-foreground">
          <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />Checking your secure reset link...
        </p>
      ) : ready === "expired" ? (
        <>
          <AuthAlert tone="error">This email link has expired or was already used. Each link works once, and only the newest email is valid. If you were resetting your password, get a new link below. If you were confirming your email, just log in.</AuthAlert>
          <a href="/forgot-password" className="doors-press mt-6 flex h-14 items-center justify-center rounded-2xl bg-brand px-5 text-base font-bold text-brand-foreground">Send me a new reset link</a>
          <a href="/?auth=login" className="mt-4 block rounded-sm text-center text-sm font-semibold text-brand hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">Back to login</a>
        </>
      ) : updated ? (
        <AuthAlert tone="success">Password updated. Redirecting to login...</AuthAlert>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          <AuthField label="New password" id="new-password" hint={PASSWORD_HINT} required type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" trailing={eye(showPassword, () => setShowPassword((c) => !c), showPassword ? "Hide new password" : "Show new password")} />
          <AuthField label="Confirm new password" id="confirm-password" required type={showConfirm ? "text" : "password"} value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="new-password" trailing={eye(showConfirm, () => setShowConfirm((c) => !c), showConfirm ? "Hide confirmation password" : "Show confirmation password")} />
          {message ? <AuthAlert tone="error">{message}</AuthAlert> : null}
          <AuthButton type="submit" busy={loading} busyLabel="Updating password...">Update password</AuthButton>
        </form>
      )}
    </AuthPage>
  )
}
