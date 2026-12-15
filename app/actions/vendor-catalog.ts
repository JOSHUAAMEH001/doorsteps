"use server"

import { createClient } from "@/lib/supabase/server"
import { safeLibraryPhoto } from "@/lib/catalog-photos"

/**
 * Vendor catalogue actions: the suggestion library and the store's business categories.
 * Every action re-checks the caller is a vendor linked to a store; RLS stays the last line of defence.
 * Suggestions are only ever added as DRAFTS (not available, no price): the vendor sets the price and publishes.
 */

type Result<T> = { data: T; error: string | null }
const GENERIC = "Something went wrong. Please try again."
const MAX_ADD = 60

/** Library photos are copied only from this project's shared catalogue folder; anything else is dropped. */
function safeSuggestionImage(value: unknown): string | null {
  return safeLibraryPhoto(value, process.env.APP_SUPABASE_URL ?? process.env.NEXT_PUBLIC_APP_SUPABASE_URL)
}

/** The draft keeps the product description only; photo credits live on /photo-credits, not in vendor-editable text. */
function draftDescription(description: unknown): string | null {
  return typeof description === "string" ? description.trim().slice(0, 300) || null : null
}

type VendorCaller = { error: string } | { error?: undefined; supabase: Awaited<ReturnType<typeof createClient>>; vendorId: string }

async function vendorCaller(): Promise<VendorCaller> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "Please log in again." } 
  const { data: profile, error } = await supabase.from("profiles").select("role, vendor_id").eq("id", user.id).maybeSingle()
  if (error) return { error: GENERIC } 
  if (profile?.role !== "vendor" || !profile.vendor_id) return { error: "You don't have permission to do that." } 
  return { supabase, vendorId: profile.vendor_id as string }
}

export type CatalogCategory = { id: string; parent_id: string | null; name: string; sort_order: number }
export type CatalogSuggestion = { id: string; title: string; category_id: string; size: string | null; brand: string | null; description: string | null; image_url: string | null }
export type CatalogData = { categories: CatalogCategory[]; suggestions: CatalogSuggestion[]; vendorCategoryIds: string[] }

export async function getVendorCatalog(): Promise<Result<CatalogData>> {
  const empty: CatalogData = { categories: [], suggestions: [], vendorCategoryIds: [] }
  const caller = await vendorCaller()
  if (caller.error !== undefined) return { data: empty, error: caller.error }
  try {
    const [cats, sugg, mine] = await Promise.all([
      caller.supabase.from("categories").select("id, parent_id, name, sort_order").eq("is_active", true).order("sort_order").order("name"),
      caller.supabase.from("product_suggestions").select("id, title, category_id, size, brand, description, image_url").eq("is_active", true).order("title").limit(1000),
      caller.supabase.from("vendor_categories").select("category_id").eq("vendor_id", caller.vendorId),
    ])
    const err = cats.error ?? sugg.error ?? mine.error
    if (err) { console.error("[vendor-catalog] load failed", err); return { data: empty, error: GENERIC } }
    return {
      data: {
        categories: (cats.data ?? []) as CatalogCategory[],
        suggestions: (sugg.data ?? []) as CatalogSuggestion[],
        vendorCategoryIds: (mine.data ?? []).map((r) => r.category_id as string),
      },
      error: null,
    }
  } catch (error) {
    console.error("[vendor-catalog] load crashed", error)
    return { data: empty, error: GENERIC }
  }
}

type SuggestionRow = { id: string; title: string; category_id: string; size: string | null; brand: string | null; sku: string | null; description: string | null; image_url: string | null }
type Caller = Exclude<VendorCaller, { error: string }>
const SUGGESTION_COLUMNS = "id, title, category_id, size, brand, sku, description, image_url"
const MAX_STARTER = 500

/** Inserts suggestions as drafts (hidden, ₦0), skipping names already on the menu. Shared by the picker and the starter menu. */
async function insertDrafts(caller: Caller, suggestions: SuggestionRow[]): Promise<Result<{ added: number; skipped: number }>> {
  const none = { added: 0, skipped: 0 }
  const [menu, cats] = await Promise.all([
    caller.supabase.from("menu_items").select("name").eq("vendor_id", caller.vendorId).limit(5000),
    caller.supabase.from("categories").select("id, name"),
  ])
  const err = menu.error ?? cats.error
  if (err) { console.error("[vendor-catalog] add lookup failed", err); return { data: none, error: GENERIC } }
  const have = new Set((menu.data ?? []).map((m) => String(m.name).trim().toLowerCase()))
  const catName = new Map((cats.data ?? []).map((c) => [c.id as string, c.name as string]))
  const rows = []
  let skipped = 0
  for (const s of suggestions) {
    const title = String(s.title).trim()
    const name = (s.size && !title.toLowerCase().includes(String(s.size).toLowerCase()) ? `${title} ${s.size}` : title).slice(0, 80)
    if (have.has(name.toLowerCase())) { skipped++; continue }
    have.add(name.toLowerCase())
    rows.push({
      vendor_id: caller.vendorId,
      name,
      description: draftDescription(s.description),
      image_url: safeSuggestionImage(s.image_url),
      price: 0,
      is_available: false, // draft: the vendor sets a real price, then publishes
      category: (catName.get(s.category_id) ?? null)?.slice(0, 40) ?? null,
      category_id: s.category_id,
      brand: s.brand ? String(s.brand).slice(0, 60) : null,
      size: s.size ? String(s.size).slice(0, 40) : null,
      sku: s.sku ? String(s.sku).slice(0, 40) : null,
    })
  }
  if (rows.length === 0) return { data: { added: 0, skipped }, error: null }
  // One insert (atomic): either every draft is added or none, so a retry can't half-duplicate.
  const { error } = await caller.supabase.from("menu_items").insert(rows)
  if (error) { console.error("[vendor-catalog] add insert failed", error); return { data: none, error: GENERIC } }
  return { data: { added: rows.length, skipped }, error: null }
}

/** Main categories plus all their subcategories. */
async function categoryFamily(caller: Caller, mainIds: string[]): Promise<string[] | null> {
  if (mainIds.length === 0) return []
  const { data, error } = await caller.supabase.from("categories").select("id, parent_id").or(`id.in.(${mainIds.join(",")}),parent_id.in.(${mainIds.join(",")})`)
  if (error) { console.error("[vendor-catalog] family lookup failed", error); return null }
  return (data ?? []).map((c) => c.id as string)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const cleanIds = (ids: unknown) => [...new Set((Array.isArray(ids) ? ids : []).map(String))].filter((id) => UUID.test(id))

/** Adds the chosen suggestions to the vendor's menu as drafts (hidden from customers, price to be set). */
export async function vendorAddFromSuggestions(ids: string[]): Promise<Result<{ added: number; skipped: number }>> {
  const none = { added: 0, skipped: 0 }
  const caller = await vendorCaller()
  if (caller.error !== undefined) return { data: none, error: caller.error }
  const unique = cleanIds(ids)
  if (unique.length === 0) return { data: none, error: "Pick at least one product." }
  if (unique.length > MAX_ADD) return { data: none, error: `Add up to ${MAX_ADD} products at a time.` }
  try {
    const { data, error } = await caller.supabase.from("product_suggestions").select(SUGGESTION_COLUMNS).in("id", unique).eq("is_active", true)
    if (error) { console.error("[vendor-catalog] add lookup failed", error); return { data: none, error: GENERIC } }
    if (!data?.length) return { data: none, error: "Those products weren't found." }
    return await insertDrafts(caller, data as SuggestionRow[])
  } catch (error) {
    console.error("[vendor-catalog] add crashed", error)
    return { data: none, error: GENERIC }
  }
}

/**
 * "Use DOORS starter menu": every active library product in the store's own categories, added as
 * drafts. Safe to tap twice: products already on the menu (same name) are skipped.
 */
export async function vendorAddStarterMenu(): Promise<Result<{ added: number; skipped: number }>> {
  const none = { added: 0, skipped: 0 }
  const caller = await vendorCaller()
  if (caller.error !== undefined) return { data: none, error: caller.error }
  try {
    const { data: mine, error: mErr } = await caller.supabase.from("vendor_categories").select("category_id").eq("vendor_id", caller.vendorId)
    if (mErr) { console.error("[vendor-catalog] starter cats failed", mErr); return { data: none, error: GENERIC } }
    const family = await categoryFamily(caller, cleanIds((mine ?? []).map((r) => r.category_id)))
    if (family === null) return { data: none, error: GENERIC }
    if (family.length === 0) return { data: none, error: "Choose your store categories first (Where customers find you)." }
    const { data, error } = await caller.supabase.from("product_suggestions").select(SUGGESTION_COLUMNS).in("category_id", family).eq("is_active", true).order("title").limit(MAX_STARTER)
    if (error) { console.error("[vendor-catalog] starter lookup failed", error); return { data: none, error: GENERIC } }
    if (!data?.length) return { data: none, error: "The library has no products for your categories yet." }
    return await insertDrafts(caller, data as SuggestionRow[])
  } catch (error) {
    console.error("[vendor-catalog] starter crashed", error)
    return { data: none, error: GENERIC }
  }
}

/** Unused drafts (hidden, ₦0) in categories the store is NOT listed under any more. */
async function unusedDraftIds(caller: Caller, removedMainIds: string[]): Promise<Result<string[]>> {
  const wanted = cleanIds(removedMainIds)
  if (wanted.length === 0) return { data: [], error: null }
  const { data: mine, error: mErr } = await caller.supabase.from("vendor_categories").select("category_id").eq("vendor_id", caller.vendorId)
  if (mErr) { console.error("[vendor-catalog] drafts cats failed", mErr); return { data: [], error: GENERIC } }
  const stillListed = new Set((mine ?? []).map((r) => r.category_id as string))
  const removed = wanted.filter((id) => !stillListed.has(id)) // never touch a category the store still has
  const family = await categoryFamily(caller, removed)
  if (family === null) return { data: [], error: GENERIC }
  if (family.length === 0) return { data: [], error: null }
  const { data, error } = await caller.supabase.from("menu_items").select("id").eq("vendor_id", caller.vendorId).eq("is_available", false).eq("price", 0).in("category_id", family).limit(1000)
  if (error) { console.error("[vendor-catalog] drafts lookup failed", error); return { data: [], error: GENERIC } }
  return { data: (data ?? []).map((r) => r.id as string), error: null }
}

export async function vendorCountUnusedDrafts(removedMainIds: string[]): Promise<Result<number>> {
  const caller = await vendorCaller()
  if (caller.error !== undefined) return { data: 0, error: caller.error }
  try {
    const ids = await unusedDraftIds(caller, removedMainIds)
    return { data: ids.data.length, error: ids.error }
  } catch (error) {
    console.error("[vendor-catalog] drafts count crashed", error)
    return { data: 0, error: GENERIC }
  }
}

/**
 * Deletes unused drafts in categories the store no longer uses. Priced, published or ever-ordered
 * products are never deleted (enforced by the database function, not just here).
 */
export async function vendorDeleteUnusedDrafts(removedMainIds: string[]): Promise<Result<{ deleted: number; kept: number }>> {
  const none = { deleted: 0, kept: 0 }
  const caller = await vendorCaller()
  if (caller.error !== undefined) return { data: none, error: caller.error }
  try {
    const ids = await unusedDraftIds(caller, removedMainIds)
    if (ids.error) return { data: none, error: ids.error }
    if (ids.data.length === 0) return { data: none, error: null }
    const { data, error } = await caller.supabase.rpc("vendor_delete_unused_drafts", { p_ids: ids.data })
    if (error) {
      // Until the owner applies the migration the function doesn't exist: say so, delete nothing.
      if (error.code === "PGRST202" || error.code === "42883") return { data: none, error: "Removing drafts isn't switched on yet. They stay hidden from customers, so nothing changes for them." }
      console.error("[vendor-catalog] drafts delete failed", error)
      return { data: none, error: GENERIC }
    }
    const deleted = typeof data === "number" ? data : 0
    return { data: { deleted, kept: ids.data.length - deleted }, error: null }
  } catch (error) {
    console.error("[vendor-catalog] drafts delete crashed", error)
    return { data: none, error: GENERIC }
  }
}

/** Replaces the store's business categories (one vendor record, listed under every category chosen). */
export async function vendorSetBusinessCategories(categoryIds: string[]): Promise<Result<null>> {
  const caller = await vendorCaller()
  if (caller.error !== undefined) return { data: null, error: caller.error }
  const wanted = new Set((Array.isArray(categoryIds) ? categoryIds : []).map(String))
  if (wanted.size === 0) return { data: null, error: "Choose at least one category." }
  try {
    const { data: valid, error: vErr } = await caller.supabase.from("categories").select("id").is("parent_id", null).eq("is_active", true).in("id", [...wanted])
    if (vErr) { console.error("[vendor-catalog] cat lookup failed", vErr); return { data: null, error: GENERIC } }
    if ((valid ?? []).length !== wanted.size) return { data: null, error: "One of those categories isn't available." }
    const { data: current, error: cErr } = await caller.supabase.from("vendor_categories").select("category_id").eq("vendor_id", caller.vendorId)
    if (cErr) { console.error("[vendor-catalog] current cats failed", cErr); return { data: null, error: GENERIC } }
    const have = new Set((current ?? []).map((r) => r.category_id as string))
    const toAdd = [...wanted].filter((id) => !have.has(id))
    const toRemove = [...have].filter((id) => !wanted.has(id))
    if (toAdd.length) {
      const { error } = await caller.supabase.from("vendor_categories").insert(toAdd.map((category_id) => ({ vendor_id: caller.vendorId, category_id })))
      if (error) { console.error("[vendor-catalog] cat add failed", error); return { data: null, error: GENERIC } }
    }
    if (toRemove.length) {
      const { error } = await caller.supabase.from("vendor_categories").delete().eq("vendor_id", caller.vendorId).in("category_id", toRemove)
      if (error) { console.error("[vendor-catalog] cat remove failed", error); return { data: null, error: GENERIC } }
    }
    return { data: null, error: null }
  } catch (error) {
    console.error("[vendor-catalog] cat set crashed", error)
    return { data: null, error: GENERIC }
  }
}
