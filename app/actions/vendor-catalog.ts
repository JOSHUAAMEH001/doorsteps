"use server"

import { createClient } from "@/lib/supabase/server"

/**
 * Vendor catalogue actions: the suggestion library and the store's business categories.
 * Every action re-checks the caller is a vendor linked to a store; RLS stays the last line of defence.
 * Suggestions are only ever added as DRAFTS (not available, no price): the vendor sets the price and publishes.
 */

type Result<T> = { data: T; error: string | null }
const GENERIC = "Something went wrong. Please try again."
const MAX_ADD = 60

function safeSuggestionImage(value: unknown): string | null {
  if (typeof value !== "string") return null
  const base = (process.env.APP_SUPABASE_URL ?? process.env.NEXT_PUBLIC_APP_SUPABASE_URL ?? "").replace(/\/+$/, "")
  const prefix = `${base}/storage/v1/object/public/menu-images/`
  const path = value.slice(prefix.length)
  if (!base || !value.startsWith(prefix) || !path.startsWith("catalog/chika-best/") || path.includes("..") || /[?#\s]/.test(path)) return null
  return value
}

function draftDescription(description: unknown, sourceNote: unknown): string | null {
  const note = typeof sourceNote === "string" ? sourceNote.match(/^PHOTO_CREDIT:\s*(.{1,280})$/)?.[1]?.trim() : null
  const credit = note ? `Photo credit: ${note}` : ""
  const maxDescriptionLength = Math.max(0, 300 - credit.length - (credit ? 1 : 0))
  const productDescription = typeof description === "string" ? description.trim().slice(0, maxDescriptionLength) : ""
  return [productDescription, credit].filter(Boolean).join("\n") || null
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
export type CatalogSuggestion = { id: string; title: string; category_id: string; size: string | null; brand: string | null; description: string | null; image_url: string | null; source_note: string | null }
export type CatalogData = { categories: CatalogCategory[]; suggestions: CatalogSuggestion[]; vendorCategoryIds: string[] }

export async function getVendorCatalog(): Promise<Result<CatalogData>> {
  const empty: CatalogData = { categories: [], suggestions: [], vendorCategoryIds: [] }
  const caller = await vendorCaller()
  if (caller.error !== undefined) return { data: empty, error: caller.error }
  try {
    const [cats, sugg, mine] = await Promise.all([
      caller.supabase.from("categories").select("id, parent_id, name, sort_order").eq("is_active", true).order("sort_order").order("name"),
      caller.supabase.from("product_suggestions").select("id, title, category_id, size, brand, description, image_url, source_note").eq("is_active", true).order("title").limit(1000),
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

/** Adds the chosen suggestions to the vendor's menu as drafts (hidden from customers, price to be set). */
export async function vendorAddFromSuggestions(ids: string[]): Promise<Result<{ added: number; skipped: number }>> {
  const none = { added: 0, skipped: 0 }
  const caller = await vendorCaller()
  if (caller.error !== undefined) return { data: none, error: caller.error }
  const unique = [...new Set((Array.isArray(ids) ? ids : []).map(String))]
  if (unique.length === 0) return { data: none, error: "Pick at least one product." }
  if (unique.length > MAX_ADD) return { data: none, error: `Add up to ${MAX_ADD} products at a time.` }
  try {
    const [sugg, menu, cats] = await Promise.all([
      caller.supabase.from("product_suggestions").select("id, title, category_id, size, brand, sku, description, image_url, source_note").in("id", unique).eq("is_active", true),
      caller.supabase.from("menu_items").select("name").eq("vendor_id", caller.vendorId),
      caller.supabase.from("categories").select("id, name"),
    ])
    const err = sugg.error ?? menu.error ?? cats.error
    if (err) { console.error("[vendor-catalog] add lookup failed", err); return { data: none, error: GENERIC } }
    const have = new Set((menu.data ?? []).map((m) => String(m.name).trim().toLowerCase()))
    const catName = new Map((cats.data ?? []).map((c) => [c.id as string, c.name as string]))
    const rows = []
    let skipped = 0
    for (const s of sugg.data ?? []) {
      const title = String(s.title).trim()
      const name = (s.size && !title.toLowerCase().includes(String(s.size).toLowerCase()) ? `${title} ${s.size}` : title).slice(0, 80)
      if (have.has(name.toLowerCase())) { skipped++; continue }
      have.add(name.toLowerCase())
      rows.push({
        vendor_id: caller.vendorId,
        name,
        description: draftDescription(s.description, s.source_note),
        image_url: safeSuggestionImage(s.image_url),
        price: 0,
        is_available: false, // draft: the vendor sets a real price, then publishes
        category: (catName.get(s.category_id as string) ?? null)?.slice(0, 40) ?? null,
        category_id: s.category_id as string,
        brand: s.brand ? String(s.brand).slice(0, 60) : null,
        size: s.size ? String(s.size).slice(0, 40) : null,
        sku: s.sku ? String(s.sku).slice(0, 40) : null,
      })
    }
    if (rows.length === 0) return { data: { added: 0, skipped }, error: skipped ? null : "Those products weren't found." }
    const { error } = await caller.supabase.from("menu_items").insert(rows)
    if (error) { console.error("[vendor-catalog] add insert failed", error); return { data: none, error: GENERIC } }
    return { data: { added: rows.length, skipped }, error: null }
  } catch (error) {
    console.error("[vendor-catalog] add crashed", error)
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
