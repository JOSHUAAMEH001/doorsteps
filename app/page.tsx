import { AppProvider } from "@/lib/store"
import { getVendors } from "@/app/actions/catalog"
import { PhoneFrame } from "@/components/app/phone-frame"
import { AppShell } from "@/components/app/app-shell"
import { AuthLinkForwarder } from "@/components/app/auth-link-forwarder"
import { LandingPage } from "@/components/landing/landing-page"
import JoinLayout from "@/app/join/layout"
import { createClient } from "@/lib/supabase/server"

type Vendors = Awaited<ReturnType<typeof getVendors>>

/**
 * Logged-out visitors to plain "/" see the public landing page (same content as /join), with
 * Log in / Sign up into the app. Decided on the server from the session cookie, before anything
 * renders, so a signed-in user never sees the landing page flash.
 * Signed-in users, and links that deliberately open the app (?auth=, ?track=, the installed
 * app's ?source=pwa), get the app exactly as before. If the session can't be checked
 * (e.g. Supabase unreachable), the app is shown, as before.
 */
async function showPublicLanding(params: { auth?: string; track?: string; source?: string }) {
  if (params.auth || params.track || params.source === "pwa") return false
  try {
    const supabase = await createClient()
    const { data, error } = await supabase.auth.getUser()
    if (data.user) return false
    // No session cookie at all: a logged-out visitor.
    if (!error || error.name === "AuthSessionMissingError") return true
    // Any other problem (network, invalid token): keep today's behaviour.
    return false
  } catch {
    return false
  }
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ auth?: string; track?: string; source?: string }>
}) {
  const params = await searchParams
  const { auth, track } = params

  if (await showPublicLanding(params)) {
    return (
      <JoinLayout>
        {/* Password-recovery / confirmation links can arrive on "/" with a #fragment. */}
        <AuthLinkForwarder />
        <LandingPage appLinks />
      </JoinLayout>
    )
  }

  // "/?track=ORDER" opens that order's tracking screen (used after online payment).
  const trackCode = typeof track === "string" && /^[A-Za-z0-9-]{3,40}$/.test(track) ? track : null

  let initialVendors: Vendors = []
  try {
    initialVendors = await getVendors()
  } catch (error) {
    // Keep the app usable if Supabase is down; vendors can load later.
    console.error("[home] getVendors failed, rendering with no vendors", error)
  }

  return (
    <AppProvider
      initialVendors={initialVendors}
      initialScreen={trackCode ? "tracking" : auth === "login" || auth === "signup" ? "auth" : "splash"}
      initialParams={trackCode ? { orderCode: trackCode } : auth === "signup" ? { authMode: "signup" } : {}}
    >
      <PhoneFrame>
        <AppShell />
      </PhoneFrame>
    </AppProvider>
  )
}
