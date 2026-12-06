// Server-only: imported by server actions, never by client components.
import type { createClient } from "@/lib/supabase/server"

/** Server-side helpers for rider verification (not callable from the browser). */

export type Supabase = Awaited<ReturnType<typeof createClient>>

/** Missing table/function/column: the migration isn't applied yet. */
export function notReady(code?: string) {
  return code === "42P01" || code === "PGRST205" || code === "42883" || code === "PGRST202" || code === "42703"
}

export type RiderVerificationStatus = {
  /** false until the database migration is applied (then nothing is required yet). */
  available: boolean
  avatarUrl: string | null
  passportSubmittedAt: string | null
  /** true when both photos are on file (or the feature isn't switched on yet). */
  complete: boolean
}

export const NOT_AVAILABLE: RiderVerificationStatus = { available: false, avatarUrl: null, passportSubmittedAt: null, complete: true }

export async function statusFor(supabase: Supabase, userId: string): Promise<RiderVerificationStatus | { error: string }> {
  const [profile, doc] = await Promise.all([
    supabase.from("profiles").select("avatar_url").eq("id", userId).maybeSingle(),
    supabase.from("rider_documents").select("submitted_at").eq("rider_id", userId).maybeSingle(),
  ])
  if (doc.error) {
    if (notReady(doc.error.code)) return NOT_AVAILABLE
    console.error("[rider-verification] status failed", doc.error)
    return { error: "We couldn't check your profile. Please try again." }
  }
  if (profile.error) {
    console.error("[rider-verification] profile failed", profile.error)
    return { error: "We couldn't check your profile. Please try again." }
  }
  const avatarUrl = (profile.data?.avatar_url as string | null) ?? null
  const passportSubmittedAt = (doc.data?.submitted_at as string | null) ?? null
  // The database decides whether photos are required right now (site_settings.rider_photos_required).
  // Fail open on an error here; the database guard on accepting an order still applies.
  const gate = await supabase.rpc("rider_profile_complete", { p_rider: userId })
  const complete = gate.error || typeof gate.data !== "boolean" ? Boolean(avatarUrl && passportSubmittedAt) : gate.data
  return { available: true, avatarUrl, passportSubmittedAt, complete }
}

/** Used by acceptRiderOrder: friendly refusal before the database guard does the same. */
export async function riderProfileBlocked(supabase: Supabase, userId: string): Promise<boolean> {
  try {
    const status = await statusFor(supabase, userId)
    return !("error" in status) && status.available && !status.complete
  } catch {
    return false // the database guard still enforces it
  }
}

