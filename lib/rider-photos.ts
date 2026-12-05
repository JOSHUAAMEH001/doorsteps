"use client"

import { createClient } from "@/lib/supabase/client"
import { squarePhoto } from "@/lib/avatar-upload"

/**
 * Rider photo uploads with real progress.
 *  - Profile photo: cropped square 512 px JPEG (same as customer profile pictures), stored in the
 *    PUBLIC "avatars" bucket at avatars/<rider id>/<uuid>.jpg.
 *  - Passport photograph: whole image, longest side 1600 px JPEG, stored in the PRIVATE
 *    "rider-documents" bucket at rider-documents/<rider id>/passport-<uuid>.jpg.
 * Uploads use the signed-in person's own session; storage RLS only lets them write into their
 * own folder. Errors are always friendly messages, never raw ones.
 */

const MAX_INPUT_MB = 20
const PASSPORT_MAX_SIDE = 1600
const UPLOAD_TIMEOUT_MS = 90_000

export type PhotoKind = "profile" | "passport"

/** Shrinks a photo for upload. Null if the browser can't read it. */
export async function preparePhoto(file: File, kind: PhotoKind): Promise<{ blob: Blob } | { error: string }> {
  if (!file.type.startsWith("image/") && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) return { error: "That isn't a photo. Take a picture or choose one from your gallery." }
  if (file.size > MAX_INPUT_MB * 1024 * 1024) return { error: `That photo is too large (max ${MAX_INPUT_MB} MB). Try another one.` }
  const blob = kind === "profile" ? await squarePhoto(file) : await shrinkPhoto(file)
  if (!blob) return { error: "We couldn't read that photo. Take a new picture or choose a JPG or PNG." }
  return { blob }
}

async function shrinkPhoto(file: File): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, PASSPORT_MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement("canvas")
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext("2d")
    if (!ctx) return null
    ctx.fillStyle = "#fff"
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    return await new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", 0.85))
  } catch {
    return null
  }
}

/**
 * Uploads a prepared photo, reporting progress (0–100). Returns the stored path, and for the
 * profile photo its public URL.
 */
export async function uploadPhoto(blob: Blob, kind: PhotoKind, onProgress: (pct: number) => void): Promise<{ path: string; publicUrl: string | null } | { error: string }> {
  const supabase = createClient()
  const { data: { session } } = await supabase.auth.getSession()
  if (!session?.access_token || !session.user?.id) return { error: "Please log in again, then try once more." }

  const bucket = kind === "profile" ? "avatars" : "rider-documents"
  const path = kind === "profile" ? `${session.user.id}/${crypto.randomUUID()}.jpg` : `${session.user.id}/passport-${crypto.randomUUID()}.jpg`
  const base = process.env.NEXT_PUBLIC_APP_SUPABASE_URL!
  const key = process.env.NEXT_PUBLIC_APP_SUPABASE_PUBLISHABLE_KEY!

  const result = await new Promise<{ ok: true } | { ok: false; status: number }>((resolve) => {
    try {
      const xhr = new XMLHttpRequest()
      xhr.open("POST", `${base}/storage/v1/object/${bucket}/${path}`)
      xhr.timeout = UPLOAD_TIMEOUT_MS
      xhr.setRequestHeader("authorization", `Bearer ${session.access_token}`)
      xhr.setRequestHeader("apikey", key)
      xhr.setRequestHeader("content-type", "image/jpeg")
      xhr.setRequestHeader("x-upsert", "false")
      xhr.setRequestHeader("cache-control", kind === "profile" ? "max-age=31536000" : "no-store")
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100))) }
      xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300 ? { ok: true } : { ok: false, status: xhr.status })
      xhr.onerror = () => resolve({ ok: false, status: 0 })
      xhr.ontimeout = () => resolve({ ok: false, status: 0 })
      xhr.send(blob)
    } catch {
      resolve({ ok: false, status: 0 })
    }
  })

  if (!result.ok) {
    if (result.status === 0) return { error: "Upload failed. Check your connection and try again." }
    if (result.status === 401) return { error: "Please log in again, then try once more." }
    if (result.status === 413) return { error: "That photo is too large. Try another one." }
    if (result.status === 400 || result.status === 403 || result.status === 404) return { error: "Photo upload isn't available right now. Please try again later." }
    return { error: "Upload failed. Please try again." }
  }
  onProgress(100)
  return { path, publicUrl: kind === "profile" ? supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl : null }
}
