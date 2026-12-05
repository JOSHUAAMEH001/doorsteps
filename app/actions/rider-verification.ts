"use server"

import { createClient } from "@/lib/supabase/server"
import { NOT_AVAILABLE, notReady, statusFor, type RiderVerificationStatus } from "@/lib/rider-verification-server"

/**
 * Rider verification: a profile photo (public "avatars" bucket, profiles.avatar_url) and a
 * passport photograph (PRIVATE "rider-documents" bucket, public.rider_documents).
 *
 * Until migration 20261205_rider_verification_photos.sql is applied, the table and bucket
 * don't exist: every action here reports `available: false` and nothing is blocked.
 * RLS and orders_guard are the real enforcement; these checks give friendly messages.
 */

export async function getMyRiderVerification(): Promise<{ data: RiderVerificationStatus; error: string | null }> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { data: NOT_AVAILABLE, error: "Please log in again." }
    const status = await statusFor(supabase, user.id)
    if ("error" in status) return { data: NOT_AVAILABLE, error: status.error }
    return { data: status, error: null }
  } catch (error) {
    console.error("[rider-verification] status crashed", error)
    return { data: NOT_AVAILABLE, error: "We couldn't check your profile. Please try again." }
  }
}

/** Saves the rider's profile photo (already uploaded to avatars/<their id>/). */
export async function saveMyProfilePhoto(url: string): Promise<{ ok: boolean; error: string | null }> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { ok: false, error: "Please log in again." }
    const ownFolder = `${process.env.APP_SUPABASE_URL}/storage/v1/object/public/avatars/${user.id}/`
    if (typeof url !== "string" || !url.startsWith(ownFolder) || url.length > 500) return { ok: false, error: "Upload your photo from the DOORS app." }
    const { data, error } = await supabase.from("profiles").update({ avatar_url: url }).eq("id", user.id).select("id").maybeSingle()
    if (error || !data) {
      if (error) console.error("[rider-verification] save photo failed", error)
      return { ok: false, error: "We couldn't save your photo. Please try again." }
    }
    return { ok: true, error: null }
  } catch (error) {
    console.error("[rider-verification] save photo crashed", error)
    return { ok: false, error: "We couldn't save your photo. Please try again." }
  }
}

/** Records the rider's passport photograph (already uploaded to rider-documents/<their id>/). */
export async function submitMyPassportPhoto(path: string): Promise<{ ok: boolean; error: string | null }> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { ok: false, error: "Please log in again." }
    if (typeof path !== "string" || !/^[0-9a-f-]{36}\/passport-[0-9a-f-]{36}\.jpg$/.test(path) || !path.startsWith(`${user.id}/`)) {
      return { ok: false, error: "Upload your passport photograph from the DOORS app." }
    }
    const { error } = await supabase.from("rider_documents").upsert({ rider_id: user.id, passport_path: path }, { onConflict: "rider_id" })
    if (error) {
      console.error("[rider-verification] passport save failed", error)
      if (notReady(error.code)) return { ok: false, error: "Passport upload isn't switched on yet. Please try again later." }
      return { ok: false, error: "We couldn't save your passport photograph. Please try again." }
    }
    return { ok: true, error: null }
  } catch (error) {
    console.error("[rider-verification] passport save crashed", error)
    return { ok: false, error: "We couldn't save your passport photograph. Please try again." }
  }
}

/* ----------------------------------------------------------------------------
 * Admin
 * ------------------------------------------------------------------------- */

const SIGNED_URL_SECONDS = 60

async function requireAdmin(): Promise<{ supabase: Awaited<ReturnType<typeof createClient>> } | { error: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "Please log in again." }
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle()
  if (profile?.role !== "admin") return { error: "You don't have permission to do that." }
  return { supabase }
}

export type AdminRiderVerification = { riderId: string; hasPhoto: boolean; passportSubmittedAt: string | null }

/** Photo / passport status for every rider (admins only). */
export async function adminRiderVerifications(): Promise<{ available: boolean; rows: AdminRiderVerification[]; error: string | null }> {
  try {
    const caller = await requireAdmin()
    if ("error" in caller) return { available: false, rows: [], error: caller.error }
    const [riders, docs] = await Promise.all([
      caller.supabase.from("profiles").select("id, avatar_url").eq("role", "rider"),
      caller.supabase.from("rider_documents").select("rider_id, submitted_at"),
    ])
    if (docs.error) {
      if (notReady(docs.error.code)) return { available: false, rows: [], error: null }
      console.error("[rider-verification] admin list failed", docs.error)
      return { available: false, rows: [], error: "Could not load rider photos." }
    }
    if (riders.error) {
      console.error("[rider-verification] admin riders failed", riders.error)
      return { available: false, rows: [], error: "Could not load rider photos." }
    }
    const submitted = new Map((docs.data ?? []).map((d) => [d.rider_id as string, d.submitted_at as string]))
    return {
      available: true,
      rows: (riders.data ?? []).map((r) => ({ riderId: r.id as string, hasPhoto: Boolean(r.avatar_url), passportSubmittedAt: submitted.get(r.id as string) ?? null })),
      error: null,
    }
  } catch (error) {
    console.error("[rider-verification] admin list crashed", error)
    return { available: false, rows: [], error: "Could not load rider photos." }
  }
}

/** A link to one rider's passport photograph that expires after 60 seconds (admins only). */
export async function adminPassportPhotoUrl(riderId: string): Promise<{ url: string | null; error: string | null }> {
  try {
    const caller = await requireAdmin()
    if ("error" in caller) return { url: null, error: caller.error }
    if (!/^[0-9a-f-]{36}$/i.test(String(riderId))) return { url: null, error: "Rider not found." }
    const { data, error } = await caller.supabase.from("rider_documents").select("passport_path").eq("rider_id", riderId).maybeSingle()
    if (error || !data?.passport_path) return { url: null, error: "No passport photograph on file for this rider." }
    const signed = await caller.supabase.storage.from("rider-documents").createSignedUrl(data.passport_path as string, SIGNED_URL_SECONDS)
    if (signed.error || !signed.data?.signedUrl) {
      console.error("[rider-verification] signed url failed", signed.error)
      return { url: null, error: "We couldn't open the passport photograph. Please try again." }
    }
    return { url: signed.data.signedUrl, error: null }
  } catch (error) {
    console.error("[rider-verification] signed url crashed", error)
    return { url: null, error: "We couldn't open the passport photograph. Please try again." }
  }
}
