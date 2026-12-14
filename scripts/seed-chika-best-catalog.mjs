import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { createClient } from "@supabase/supabase-js"

const catalogPath = new URL("../data/chika-best-catalog.json", import.meta.url)
const catalog = JSON.parse(await readFile(catalogPath, "utf8"))
const apply = process.argv.includes("--apply")
const checkImages = process.argv.includes("--check-images")
const allowedImageHosts = new Set([
  "images.openfoodfacts.org",
  "commons.wikimedia.org",
  "upload.wikimedia.org",
  "thumb.wikimedia.org",
])
const maxImageBytes = 15 * 1024 * 1024
const bucketName = "menu-images"
const namespace = "b7e15162-8aed-4e9d-9b2d-6f0b93a62e1c"

function stableUuid(value) {
  const namespaceHex = namespace.replaceAll("-", "")
  const namespaceBytes = Buffer.from(namespaceHex, "hex")
  const digest = createHash("sha1").update(namespaceBytes).update(value).digest("hex")
  const bytes = digest.slice(0, 32).split("")
  bytes[12] = "5"
  bytes[16] = ((Number.parseInt(bytes[16], 16) & 0x3) | 0x8).toString(16)
  const hex = bytes.join("")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function normalized(value) {
  return String(value ?? "").trim().toLocaleLowerCase("en")
}

function validateCatalog() {
  const items = catalog.items
  if (!Array.isArray(items) || items.length !== 20) {
    throw new Error(`Expected exactly 20 catalogue items; found ${items?.length ?? 0}.`)
  }

  const keys = new Set()
  const categories = new Set()
  const invalid = []
  for (const item of items) {
    if (!item.key || keys.has(item.key)) invalid.push(`duplicate or missing key: ${item.key ?? "(empty)"}`)
    keys.add(item.key)
    if (!item.title || item.title.length < 2 || item.title.length > 120) invalid.push(`${item.key}: title must be 2–120 characters`)
    if (!item.categorySlug) invalid.push(`${item.key}: categorySlug is required`)
    categories.add(item.categorySlug)
    if (!item.brand || item.brand.length > 60) invalid.push(`${item.key}: brand must be present and at most 60 characters`)
    if (!item.size || item.size.length > 40) invalid.push(`${item.key}: size must be present and at most 40 characters`)
    if (!item.description || item.description.length > 300) invalid.push(`${item.key}: description must be 1–300 characters`)
    if (!Number.isInteger(item.estimatedPriceNgn?.min) || !Number.isInteger(item.estimatedPriceNgn?.max) || item.estimatedPriceNgn.min <= 0 || item.estimatedPriceNgn.max < item.estimatedPriceNgn.min) {
      invalid.push(`${item.key}: estimatedPriceNgn must be a positive low/high range`)
    }
    if (!item.image?.sourceUrl && !String(item.image?.status ?? "").startsWith("needs-authentic-photo")) {
      invalid.push(`${item.key}: missing image source must be explicitly flagged`)
    }
    if (item.image?.sourceUrl && !item.image?.credit) invalid.push(`${item.key}: sourced photo needs attribution`)
  }
  if (invalid.length) throw new Error(`Catalogue validation failed:\n- ${invalid.join("\n- ")}`)
  return { items, categories }
}

async function downloadImage(item) {
  const sourceUrl = item.image?.sourceUrl
  if (!sourceUrl) return { item, body: null, contentType: null, extension: null }
  const parsed = new URL(sourceUrl)
  if (parsed.protocol !== "https:" || !allowedImageHosts.has(parsed.hostname)) {
    throw new Error(`${item.key}: image host is not on the allowlist.`)
  }

  let response
  for (let attempt = 0; attempt < 3; attempt += 1) {
    response = await fetch(sourceUrl, {
      headers: { "user-agent": "DOORS-ChikaBest-CatalogImporter/1.0 (image attribution preserved)" },
      signal: AbortSignal.timeout(20000),
    })
    if (response.status !== 429 && response.status !== 503) break
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)))
  }
  if (!response.ok) throw new Error(`${item.key}: source image returned HTTP ${response.status}.`)
  const finalUrl = new URL(response.url)
  if (finalUrl.protocol !== "https:" || !allowedImageHosts.has(finalUrl.hostname)) {
    throw new Error(`${item.key}: image redirected to an unapproved host.`)
  }

  const contentType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase()
  const extensions = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }
  const extension = extensions[contentType]
  if (!extension) throw new Error(`${item.key}: unsupported image content type ${contentType || "(missing)"}.`)

  const body = Buffer.from(await response.arrayBuffer())
  if (body.length === 0 || body.length > maxImageBytes) {
    throw new Error(`${item.key}: image size must be between 1 byte and 15 MB.`)
  }
  return { item, body, contentType, extension }
}

const { items, categories } = validateCatalog()
const missingPhotos = items.filter((item) => !item.image?.sourceUrl)
console.log(`Validated ${items.length} products across ${categories.size} subcategories.`)
console.log(`${items.length - missingPhotos.length} have image sources; ${missingPhotos.length} are explicitly flagged for authentic vendor photos.`)
if (missingPhotos.length) {
  console.log(`Photo follow-up: ${missingPhotos.map((item) => item.title).join("; ")}`)
}

if (!apply) {
  if (checkImages) {
    const checks = []
    for (const item of items) checks.push(await downloadImage(item))
    const sourced = checks.filter((entry) => entry.body).length
    console.log(`Verified ${sourced} sourced product images; ${missingPhotos.length} entries remain flagged for authentic vendor photos.`)
    console.log("Image-only check completed. No Supabase or Storage calls made.")
  } else {
    console.log("Dry run only. No Supabase or Storage calls made. Add --check-images to validate source links, or --apply to seed the product suggestion library.")
  }
  process.exit(0)
}

const supabaseUrl = process.env.APP_SUPABASE_URL || process.env.SUPABASE_URL
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!supabaseUrl || !serviceRoleKey) {
  throw new Error("--apply requires APP_SUPABASE_URL (or SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY in the environment.")
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})
const { data: vendor, error: vendorError } = await supabase
  .from("vendors")
  .select("id, name")
  .eq("id", catalog.vendor.id)
  .maybeSingle()
if (vendorError) throw new Error(`Could not verify target vendor: ${vendorError.message}`)
if (!vendor || normalized(vendor.name) !== normalized(catalog.vendor.name)) {
  throw new Error("Target vendor ID did not resolve to Chika Best; no data was written.")
}

const { data: categoryRows, error: categoryError } = await supabase
  .from("categories")
  .select("id, slug, parent_id, is_active")
  .in("slug", [...categories])
if (categoryError) throw new Error(`Could not verify category slugs: ${categoryError.message}`)
const categoryIds = new Map((categoryRows ?? []).map((row) => [row.slug, row]))
const missingCategories = [...categories].filter((slug) => !categoryIds.get(slug)?.is_active)
if (missingCategories.length) throw new Error(`Missing or inactive categories: ${missingCategories.join(", ")}. No data was written.`)

// Validate every image before uploading anything. Missing product photos remain null; no placeholders are generated.
const preparedImages = []
for (const item of items) preparedImages.push(await downloadImage(item))
const uploadedUrls = new Map()
for (const prepared of preparedImages) {
  if (!prepared.body) continue
  const objectPath = `catalog/chika-best/${prepared.item.key}.${prepared.extension}`
  const { error } = await supabase.storage.from(bucketName).upload(objectPath, prepared.body, {
    contentType: prepared.contentType,
    cacheControl: "31536000",
    upsert: true,
  })
  if (error) throw new Error(`Photo upload failed for ${prepared.item.key}: ${error.message}`)
  const { data } = supabase.storage.from(bucketName).getPublicUrl(objectPath)
  uploadedUrls.set(prepared.item.key, data.publicUrl)
}

const relevantCategoryIds = [...new Set([...categoryIds.values()].map((row) => row.id))]
const { data: existingRows, error: existingError } = await supabase
  .from("product_suggestions")
  .select("title, size, category_id")
  .in("category_id", relevantCategoryIds)
  .limit(2000)
if (existingError) throw new Error(`Could not check existing suggestions: ${existingError.message}`)

const existingKeys = new Set((existingRows ?? []).map((row) => `${row.category_id}|${normalized(row.title)}|${normalized(row.size)}`))
const rows = []
for (const item of items) {
  const category = categoryIds.get(item.categorySlug)
  const duplicateKey = `${category.id}|${normalized(item.title)}|${normalized(item.size)}`
  if (existingKeys.has(duplicateKey)) continue
  existingKeys.add(duplicateKey)

  const photoNote = item.image?.credit
    ? `PHOTO_CREDIT: ${item.image.credit}`
    : `PHOTO_PENDING: ${item.image?.note ?? "Obtain a genuine photo of the exact vendor product before publication."}`
  rows.push({
    id: stableUuid(`doors/chika-best/${item.key}`),
    title: item.title,
    category_id: category.id,
    description: item.description,
    brand: item.brand,
    size: item.size,
    sku: null,
    image_url: uploadedUrls.get(item.key) ?? null,
    evidence: "suggestion",
    source_note: photoNote,
    is_active: true,
  })
}

if (rows.length) {
  const { error } = await supabase
    .from("product_suggestions")
    .upsert(rows, { onConflict: "id", ignoreDuplicates: true })
  if (error) throw new Error(`Suggestion import failed: ${error.message}. Re-run is safe; already-uploaded photo paths are deterministic.`)
}

console.log(`Seeded ${rows.length} new suggestions; skipped ${items.length - rows.length} existing title/size matches.`)
console.log("No menu_items rows, prices, stock quantities, or availability values were written.")
