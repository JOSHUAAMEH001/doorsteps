// Seeds the SHARED DOORS product library (product_suggestions) from data/chika-best-catalog.json.
// The library is visible to every vendor in the matching categories; nothing is added to any
// vendor's menu, and no price, stock or availability is ever written.
//
//   node scripts/seed-chika-best-catalog.mjs                 validate the file only (default; no network)
//   node scripts/seed-chika-best-catalog.mjs --check-images  also download each photo (no Supabase calls)
//   node scripts/seed-chika-best-catalog.mjs --plan          read-only: show what --apply would insert/upload
//   node scripts/seed-chika-best-catalog.mjs --apply         insert missing rows and upload only their photos
//
// --plan and --apply need APP_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the shell environment
// of the person running it. Never put the service key in the app or in Vercel's frontend env.
import { readFile } from "node:fs/promises"
import { ALLOWED_IMAGE_HOSTS, STORAGE_FOLDER, duplicateKey, objectPathFor, planImport, suggestionRow, validateCatalog } from "./catalog-import-lib.mjs"

const catalog = JSON.parse(await readFile(new URL("../data/chika-best-catalog.json", import.meta.url), "utf8"))
const args = new Set(process.argv.slice(2))
const apply = args.has("--apply")
const plan = args.has("--plan")
const checkImages = args.has("--check-images")
const MAX_IMAGE_BYTES = 15 * 1024 * 1024
const BUCKET = "menu-images"
const EXTENSIONS = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }

async function downloadImage(item) {
  const sourceUrl = item.image?.sourceUrl
  if (!sourceUrl) return null
  let response
  for (let attempt = 0; attempt < 3; attempt += 1) {
    response = await fetch(sourceUrl, {
      headers: { "user-agent": "DOORS-CatalogImporter/2.0 (attribution preserved)" },
      redirect: "follow",
      signal: AbortSignal.timeout(20000),
    })
    if (response.status !== 429 && response.status !== 503) break
    if (attempt < 2) await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)))
  }
  if (!response.ok) throw new Error(`source image returned HTTP ${response.status}`)
  const finalUrl = new URL(response.url)
  if (finalUrl.protocol !== "https:" || !ALLOWED_IMAGE_HOSTS.has(finalUrl.hostname)) throw new Error("image redirected to an unapproved host")
  const contentType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase()
  const extension = EXTENSIONS[contentType]
  if (!extension) throw new Error(`unsupported image type ${contentType || "(missing)"}`)
  const body = Buffer.from(await response.arrayBuffer())
  if (body.length === 0 || body.length > MAX_IMAGE_BYTES) throw new Error("image must be between 1 byte and 15 MB")
  return { body, contentType, extension }
}

const { items, categories } = validateCatalog(catalog)
const noPhoto = items.filter((i) => !i.image?.sourceUrl)
console.log(`Validated ${items.length} products across ${categories.size} subcategories.`)
console.log(`${items.length - noPhoto.length} have sample photos; ${noPhoto.length} have none (vendors add their own): ${noPhoto.map((i) => i.title).join("; ") || "-"}`)

if (!apply && !plan) {
  if (checkImages) {
    let ok = 0
    const failed = []
    for (const item of items) {
      if (!item.image?.sourceUrl) continue
      try { await downloadImage(item); ok += 1 } catch (e) { failed.push(`${item.key}: ${e.message}`) }
    }
    console.log(`Downloaded ${ok} photos.${failed.length ? ` ${failed.length} failed:\n- ${failed.join("\n- ")}` : ""}`)
    console.log("Image check only. No Supabase or Storage calls made.")
    process.exit(failed.length ? 1 : 0)
  }
  console.log("Validation only. No network calls made. Use --check-images, --plan (read-only) or --apply.")
  process.exit(0)
}

const supabaseUrl = process.env.APP_SUPABASE_URL || process.env.SUPABASE_URL
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!supabaseUrl || !serviceRoleKey) {
  console.error("--plan/--apply need APP_SUPABASE_URL (or SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY in your shell. Nothing was read or written.")
  process.exit(1)
}
const { createClient } = await import("@supabase/supabase-js")
const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } })

// Read-only lookups (used by both --plan and --apply).
const { data: categoryRows, error: categoryError } = await supabase.from("categories").select("id, slug, is_active").in("slug", [...categories])
if (categoryError) { console.error(`Could not read categories: ${categoryError.message}. Nothing was written.`); process.exit(1) }
const categoryIds = new Map((categoryRows ?? []).map((r) => [r.slug, r]))
const ids = [...new Set((categoryRows ?? []).map((r) => r.id))]
const { data: existingRows, error: existingError } = ids.length
  ? await supabase.from("product_suggestions").select("title, size, category_id").in("category_id", ids).limit(5000)
  : { data: [], error: null }
if (existingError) { console.error(`Could not read existing suggestions: ${existingError.message}. Nothing was written.`); process.exit(1) }
const existing = new Set((existingRows ?? []).map((r) => duplicateKey(r.category_id, r.title, r.size)))
const { data: objects, error: listError } = await supabase.storage.from(BUCKET).list(STORAGE_FOLDER, { limit: 1000 })
if (listError) { console.error(`Could not list ${STORAGE_FOLDER}: ${listError.message}. Nothing was written.`); process.exit(1) }
const storedNames = new Set((objects ?? []).map((o) => o.name))

const { insert, skip, missingCategories } = planImport(items, categoryIds, existing)
if (missingCategories.length) {
  console.error(`Missing or inactive categories: ${missingCategories.join(", ")}. Nothing was written.`)
  process.exit(1)
}
const storedFor = (key) => [...storedNames].find((n) => n.startsWith(`${key}.`)) ?? null
console.log(`Would insert ${insert.length} new suggestions; ${skip.length} already exist and are left untouched.`)
for (const { item } of insert) {
  const photo = !item.image?.sourceUrl ? "no photo" : storedFor(item.key) ? `reuse ${STORAGE_FOLDER}/${storedFor(item.key)}` : "upload photo"
  console.log(`  + ${item.title} (${item.size}) – ${photo}`)
}
for (const item of skip) console.log(`  = ${item.title} (${item.size}) – exists, skipped`)

if (!apply) {
  console.log("Plan only. Nothing was written.")
  process.exit(0)
}

// --apply: per item, get the photo (reuse an existing object, never overwrite), then insert the row.
// An item whose photo fails is skipped (not inserted without its photo), so a re-run can finish it.
const rows = []
const failures = []
for (const { item, categoryId } of insert) {
  let imageUrl = null
  try {
    if (item.image?.sourceUrl) {
      let name = storedFor(item.key)
      if (!name) {
        const img = await downloadImage(item)
        const path = objectPathFor(item.key, img.extension)
        const { error } = await supabase.storage.from(BUCKET).upload(path, img.body, { contentType: img.contentType, cacheControl: "31536000", upsert: false })
        if (error && !/exists|duplicate/i.test(error.message)) throw new Error(`upload failed: ${error.message}`)
        name = path.slice(STORAGE_FOLDER.length + 1)
      }
      imageUrl = supabase.storage.from(BUCKET).getPublicUrl(`${STORAGE_FOLDER}/${name}`).data.publicUrl
    }
    rows.push(suggestionRow(item, categoryId, imageUrl))
  } catch (e) {
    failures.push(`${item.key}: ${e.message}`)
  }
}

let inserted = 0
if (rows.length) {
  const { data, error } = await supabase.from("product_suggestions").upsert(rows, { onConflict: "id", ignoreDuplicates: true }).select("id")
  if (error) failures.push(`insert failed (no rows written in this batch): ${error.message}`)
  else inserted = data?.length ?? 0
}
console.log(`Inserted ${inserted} suggestions; skipped ${skip.length} existing.`)
if (failures.length) console.error(`${failures.length} item(s) not imported – fix and re-run (safe):\n- ${failures.join("\n- ")}`)
console.log("No menu_items rows, prices, stock quantities or availability values were written.")
process.exit(failures.length ? 1 : 0)
