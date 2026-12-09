"use client"

import { useRef, useState, type FormEvent } from "react"
import { Eye, EyeOff } from "lucide-react"
import { mutate } from "swr"
import { AuthAlert, AuthButton, AuthField, AuthPage, rise } from "@/components/auth/auth-ui"
import { landingScreen, useApp } from "@/lib/store"
import { createClient } from "@/lib/supabase/client"
import { getCurrentProfile } from "@/app/actions/roles"
import { InstallEntry } from "@/components/pwa/install-entry"

/**
 * New passwords need at least 8 characters (owner decision; matches Supabase → Auth → Email →
 * "Minimum password length" and the reset-password page). Logging in is not limited by this,
 * so people with older, shorter passwords can still sign in.
 */
const MIN_PASSWORD_LENGTH = 8

function authErrorMessage(error: unknown, mode: "login" | "signup") {
  const { code, status } = (error ?? {}) as { code?: string; status?: number }

  if (code === "email_not_confirmed") {
    return "Please confirm your email address. Check your inbox for the link."
  }
  if (code === "weak_password") return `Choose a stronger password with at least ${MIN_PASSWORD_LENGTH} characters.`
  if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit" || status === 429) {
    return "Too many attempts. Please wait a moment and try again."
  }
  if (mode === "login" && code === "invalid_credentials") {
    return "Invalid email or password."
  }
  return mode === "login"
    ? "We couldn't sign you in right now. Please try again."
    : "We couldn't create your account right now. Please try again."
}

export function AuthScreen() {
  const { navigate, signIn, cart, params } = useApp()
  const [mode, setMode] = useState<"login" | "signup">(params.authMode === "signup" ? "signup" : "login")
  const [fullName, setFullName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState("")
  const [messageType, setMessageType] = useState<"error" | "success">("error")
  const requestInFlight = useRef(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (requestInFlight.current) return

    const cleanName = fullName.replace(/\s+/g, " ").trim()
    if (mode === "signup" && cleanName.length < 2) {
      setMessageType("error")
      setMessage("Enter your name.")
      return
    }
    if (!email.trim() || !password) {
      setMessageType("error")
      setMessage("Enter your email address and password.")
      return
    }
    if (mode === "signup" && password.length < MIN_PASSWORD_LENGTH) {
      setMessageType("error")
      setMessage(`Choose a password with at least ${MIN_PASSWORD_LENGTH} characters.`)
      return
    }

    requestInFlight.current = true
    setLoading(true)
    setMessage("")

    try {
      const supabase = createClient()
      const redirectTo = process.env.NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL ?? `${window.location.origin}/auth/callback`
      const result = mode === "login"
        ? await supabase.auth.signInWithPassword({ email: email.trim(), password })
        : await supabase.auth.signUp({
            email: email.trim(),
            password,
            // The name is saved to the customer's profile when the account is created.
            options: { emailRedirectTo: redirectTo, data: { full_name: cleanName.slice(0, 80) } },
          })

      if (result.error) {
        setMessageType("error")
        setMessage(authErrorMessage(result.error, mode))
        return
      }

      if (mode === "signup" && !result.data.session) {
        setMessageType("success")
        setMessage("Account created. Check your email to confirm your account, then log in.")
        setMode("login")
        setPassword("")
        return
      }

      signIn((mode === "signup" && cleanName) || email.split("@")[0] || "Customer")
      const profile = await getCurrentProfile()
      await mutate("current-profile", profile, { revalidate: false })
      const landing = landingScreen(profile.data?.role, cart.length > 0)
      // Customers without a cart keep landing on their orders, as before.
      navigate(landing === "home" ? "orders" : landing)
    } catch {
      setMessageType("error")
      setMessage(mode === "login"
        ? "We couldn't sign you in right now. Please try again."
        : "We couldn't create your account right now. Please try again.")
    } finally {
      requestInFlight.current = false
      setLoading(false)
    }
  }

  return (
    <AuthPage
      title={mode === "login" ? "Welcome back" : "Create your account"}
      subtitle={mode === "login" ? "Log in to order from nearby stores and track your delivery." : "Sign up to place and track your orders."}
      footer={<InstallEntry variant="button" className="justify-center" />}
    >
      <form onSubmit={handleSubmit} className="flex flex-1 flex-col gap-5" noValidate={false}>
        {mode === "signup" ? (
          <AuthField
            className="doors-rise"
            style={rise(3)}
            label="Your name"
            id="auth-name"
            type="text"
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            placeholder="e.g. Chika Eze"
            autoComplete="name"
            maxLength={80}
            required
          />
        ) : null}
        <AuthField
          className="doors-rise"
          style={rise(3)}
          label="Email address"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
          autoComplete="email"
          required
        />
        <AuthField
          className="doors-rise"
          style={rise(4)}
          label="Password"
          type={passwordVisible ? "text" : "password"}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder={mode === "signup" ? `At least ${MIN_PASSWORD_LENGTH} characters` : "Your password"}
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          required
          minLength={mode === "signup" ? MIN_PASSWORD_LENGTH : undefined}
          trailing={
            <button
              type="button"
              onClick={() => setPasswordVisible((current) => !current)}
              aria-label={passwordVisible ? "Hide password" : "Show password"}
              aria-pressed={passwordVisible}
              className="inline-flex size-10 items-center justify-center rounded-xl text-muted-foreground transition hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              {passwordVisible ? <EyeOff aria-hidden="true" className="size-5" /> : <Eye aria-hidden="true" className="size-5" />}
            </button>
          }
        />

        {mode === "login" ? (
          <a
            href={`/forgot-password?email=${encodeURIComponent(email)}`}
            className="doors-rise -mt-2 self-end rounded-sm text-sm font-semibold text-brand underline-offset-4 transition hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            style={rise(5)}
          >
            Forgot password?
          </a>
        ) : null}

        {message ? <AuthAlert tone={messageType}>{message}</AuthAlert> : null}
        {messageType === "success" && message ? (
          <p className="-mt-3 text-xs leading-relaxed text-muted-foreground">Can&apos;t find our email? Please check your spam or junk folder too.</p>
        ) : null}

        <div className="doors-rise mt-auto flex flex-col gap-3 pt-4" style={rise(6)}>
          <AuthButton type="submit" busy={loading} busyLabel={mode === "login" ? "Signing in..." : "Creating account..."}>
            {mode === "login" ? "Log in" : "Create account"}
          </AuthButton>
          <AuthButton
            type="button"
            variant="secondary"
            onClick={() => { signIn("Guest", true); navigate("home") }}
          >
            Continue as guest
          </AuthButton>
          <p className="pt-2 text-center text-sm text-muted-foreground">
            {mode === "login" ? "New to Doorsteps? " : "Already have an account? "}
            <button
              type="button"
              onClick={() => { setMode(mode === "login" ? "signup" : "login"); setMessage(""); setPassword("") }}
              className="rounded-sm font-bold text-brand underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              {mode === "login" ? "Create an account" : "Log in"}
            </button>
          </p>
        </div>
      </form>
    </AuthPage>
  )
}
