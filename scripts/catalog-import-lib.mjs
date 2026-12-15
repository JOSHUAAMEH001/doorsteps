// Pure helpers for the shared product-library importer (no network, no Supabase).
// Kept separate so they can be unit-tested with `node --test`.
import { createHash } from "node:crypto"

export const STORAGE_FOLDER = "catalog/shared"
export const ALLOWED_IMAGE_HOSTS = new Set([
  "images.openfoodfacts.org",
  "commons.wikimedia.org",
  "upload.wikimedia.org",
  "thumb.wikimedia.org",
])
const NAMESPACE = "b7e15162-8aed-4e9d-9b2d-6f0b93a62e1c"

/** Deterministic UUIDv5-style id, so a re-run targets the same row. */
export function stableUuid(value) {
  const digest = createHash("sha1").update(Buffer.from(NAMESPACE.replaceAll("-", ""), "hex")).update(value).digest("hex")
  const b = digest.slice(0, 32).split("")
  b[12] = "5"
  b[16] = ((Number.parseInt(b[16], 16) & 0x3) | 0x8).toString(16)
  const h = b.join("")
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export function normalized(value) {
  return String(value ?? "").trim().toLocaleLowerCase("en")
}

/** Same rule as the DB unique index: (category_id, lower(title), coalesce(lower(size), '')). */
export function duplicateKey(categoryId, title, size) {
  return `${categoryId}|${normalized(title)}|${normalized(size)}`
}

/** Throws with every problem listed; returns the items and the subcategory slugs they use. */
export function validateCatalog(catalog) {
  const items = catalog?.items
  if (!Array.isArray(items) || items.length === 0 || items.length > 200) {
    throw new Error(`Expected 1–200 catalogue items; found ${Array.isArray(items) ? items.length : 0}.`)
  }
  const keys = new Set()
  const titles = new Set()
  const categories = new Set()
  const invalid = []
  for (const item of items) {
    const k = item?.key
    if (typeof k !== "string" || !/^[a-z0-9-]{2,80}$/.test(k) || keys.has(k)) invalid.push(`duplicate, missing or unsafe key: ${k ?? "(empty)"}`)
    keys.add(k)
    if (typeof item.title !== "string" || item.title.trim().length < 2 || item.title.length > 120) invalid.push(`${k}: title must be 2–120 characters`)
    if (/estimate|placeholder|review|todo|tbc/i.test(item.title ?? "")) invalid.push(`${k}: title contains a review note`)
    if (!item.categorySlug) invalid.push(`${k}: categorySlug is required`)
    categories.add(item.categorySlug)
    const tk = `${item.categorySlug}|${normalized(item.title)}|${normalized(item.size)}`
    if (titles.has(tk)) invalid.push(`${k}: same title and size as another item in this file`)
    titles.add(tk)
    if (item.brand !== undefined && (typeof item.brand !== "string" || !item.brand.trim() || item.brand.length > 60)) invalid.push(`${k}: brand, when given, must be 1–60 characters`)
    if (typeof item.size !== "string" || !item.size.trim() || item.size.length > 40) invalid.push(`${k}: size must be 1–40 characters`)
    if (typeof item.description !== "string" || !item.description.trim() || item.description.length > 300) invalid.push(`${k}: description must be 1–300 characters`)
    const p = item.estimatedPriceNgn
    if (!Number.isInteger(p?.min) || !Number.isInteger(p?.max) || p.min <= 0 || p.max < p.min) invalid.push(`${k}: estimatedPriceNgn must be a positive low/high range`)
    const img = item.image ?? {}
    if (img.sourceUrl) {
      let host = ""
      try { const u = new URL(img.sourceUrl); host = u.protocol === "https:" ? u.hostname : "" } catch { /* invalid */ }
      if (!ALLOWED_IMAGE_HOSTS.has(host)) invalid.push(`${k}: image host is not on the allowlist`)
      if (typeof img.credit !== "string" || !img.credit.trim() || img.credit.length > 200) invalid.push(`${k}: sourced photo needs an attribution credit (max 200 characters)`)
    } else if (!String(img.status ?? "").startsWith("needs-authentic-photo")) {
      invalid.push(`${k}: a missing photo must be flagged needs-authentic-photo`)
    }
  }
  if (invalid.length) throw new Error(`Catalogue validation failed:\n- ${invalid.join("\n- ")}`)
  return { items, categories }
}

/** Storage path for an item's photo; the extension comes from the downloaded content type. */
export function objectPathFor(key, extension) {
  return `${STORAGE_FOLDER}/${key}.${extension}`
}

/**
 * Decide what a run would do, before any upload. Only items whose row doesn't exist yet are
 * inserted, and only those items' photos are uploaded (so a re-run uploads nothing).
 * categoryIds: Map slug -> { id, is_active }. existing: Set of duplicateKey()s already in the DB.
 */
export function planImport(items, categoryIds, existing) {
  const seen = new Set(existing)
  const insert = []
  const skip = []
  const missingCategories = []
  for (const item of items) {
    const category = categoryIds.get(item.categorySlug)
    if (!category?.is_active || !category.id) { missingCategories.push(item.categorySlug); continue }
    const dk = duplicateKey(category.id, item.title, item.size)
    if (seen.has(dk)) { skip.push(item); continue }
    seen.add(dk)
    insert.push({ item, categoryId: category.id })
  }
  return { insert, skip, missingCategories: [...new Set(missingCategories)] }
}

/** The product_suggestions row for one item. Never carries a price or anything vendor-specific. */
export function suggestionRow(item, categoryId, imageUrl) {
  const note = item.image?.credit
    ? `PHOTO_CREDIT: ${item.image.credit}`
    : `PHOTO_PENDING: ${item.image?.note ?? "No photo; the vendor adds their own."}`
  return {
    id: stableUuid(`doors/library/${item.key}`),
    title: item.title.trim(),
    category_id: categoryId,
    description: item.description.trim(),
    brand: item.brand ? item.brand.trim() : null,
    size: item.size.trim(),
    sku: null,
    image_url: imageUrl ?? null,
    evidence: "suggestion",
    source_note: note.slice(0, 300),
    is_active: true,
  }
}
