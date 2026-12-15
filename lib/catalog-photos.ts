/**
 * Sample photos from the shared DOORS product library.
 *
 * Library photos are third-party pictures (Open Food Facts / Wikimedia Commons, CC BY-SA)
 * stored in the public "menu-images" bucket under catalog/. They are never the vendor's own
 * stock photo, so anywhere they appear they are labelled "Sample photo" and credited on the
 * /photo-credits page. A vendor's own uploads live under vendors/<vendor id>/ instead, so the
 * folder alone tells the two apart and nobody can switch the label off.
 */

export const CATALOG_PHOTO_FOLDER = "catalog/shared/"
const PUBLIC_PATH = "/storage/v1/object/public/menu-images/"

/** The object path inside menu-images, or null if the URL isn't a menu-images public URL. */
function menuImagePath(url: string): string | null {
  const at = url.indexOf(PUBLIC_PATH)
  if (at < 0) return null
  const path = url.slice(at + PUBLIC_PATH.length)
  if (!path || path.includes("..") || /[?#\s\\]/.test(path)) return null
  return path
}

/** True when the photo is a library sample photo (not the vendor's own). */
export function isSamplePhoto(url: string | null | undefined): boolean {
  if (typeof url !== "string" || !url) return false
  return menuImagePath(url)?.startsWith("catalog/") ?? false
}

/**
 * A library photo URL that is safe to copy into a vendor's draft: it must be on this
 * project's Supabase storage, in the shared catalogue folder, with a plain file name.
 */
export function safeLibraryPhoto(url: unknown, supabaseUrl: string | undefined): string | null {
  if (typeof url !== "string") return null
  const base = (supabaseUrl ?? "").replace(/\/+$/, "")
  if (!base || !url.startsWith(`${base}${PUBLIC_PATH}`)) return null
  const path = menuImagePath(url)
  if (!path || !path.startsWith(CATALOG_PHOTO_FOLDER)) return null
  return /^[a-z0-9-]+\.(jpg|png|webp)$/.test(path.slice(CATALOG_PHOTO_FOLDER.length)) ? url : null
}

/** The library key of a sample photo (its file name without extension), for credits. */
export function samplePhotoKey(url: string | null | undefined): string | null {
  if (!isSamplePhoto(url)) return null
  const name = (menuImagePath(url as string) ?? "").split("/").pop() ?? ""
  return name.replace(/\.(jpg|png|webp)$/, "") || null
}

/**
 * Browser-only: before an item becomes visible to customers with a library photo, make sure the
 * vendor knows it is a sample, not their own stock. Returns true to continue. Asks only when the
 * item is going live now, or going live with a different sample photo than before.
 */
export function confirmSamplePhotoPublish(next: { available: boolean; imageUrl: string | null | undefined }, before?: { available: boolean; imageUrl: string | null | undefined } | null): boolean {
  if (!next.available || !isSamplePhoto(next.imageUrl)) return true
  if (before?.available && before.imageUrl === next.imageUrl) return true
  if (typeof window === "undefined") return true
  return window.confirm(
    "This product uses a DOORS sample photo, not a photo of your own stock.\n\nCustomers will see it labelled \"Sample photo\". Replace it with your own photo as soon as you can.\n\nMake it available anyway?",
  )
}
