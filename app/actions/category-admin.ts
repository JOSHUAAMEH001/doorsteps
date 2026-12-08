"use server"

import { updateTag } from "next/cache"
import { createClient } from "@/lib/supabase/server"

/**
 * Admin category manager. Categories are hidden, never deleted (products and stores may use them).
 * Every action re-checks the admin role; RLS ("admin manages categories", "admin manages vendor
 * categories") enforces the same rule in the database.
 */
export type AdminCategory = { id: string; parent_id: string | null; name: string; sort_order: number; is_active: boolean }
export type AdminVendorCats = { id: string; name: string; categoryIds: string[] }
type Result<T> = { data: T; error: string | null }
const GENERIC = "Something went wrong. Please try again."

async function adminClient() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle()
  return data?.role === "admin" ? supabase : null
}

function refresh() {
  try { updateTag("catalog-vendors") } catch { /* outside a server action */ }
}

export async function adminGetCategories(): Promise<Result<{ categories: AdminCategory[]; vendors: AdminVendorCats[] }>> {
  const empty = { categories: [], vendors: [] }
  const supabase = await adminClient()
  if (!supabase) return { data: empty, error: "You don't have permission to view this." }
  const [cats, vendors, links] = await Promise.all([
    supabase.from("categories").select("id, parent_id, name, sort_order, is_active").order("sort_order").order("name"),
    supabase.from("vendors").select("id, name").order("name"),
    supabase.from("vendor_categories").select("vendor_id, category_id"),
  ])
  const err = cats.error ?? vendors.error ?? links.error
  if (err) { console.error("[category-admin] load failed", err); return { data: empty, error: GENERIC } }
  const byVendor = new Map<string, string[]>()
  for (const l of links.data ?? []) byVendor.set(l.vendor_id, [...(byVendor.get(l.vendor_id) ?? []), l.category_id])
  return {
    data: {
      categories: (cats.data ?? []) as AdminCategory[],
      vendors: (vendors.data ?? []).map((v) => ({ id: v.id as string, name: v.name as string, categoryIds: byVendor.get(v.id as string) ?? [] })),
    },
    error: null,
  }
}

const slugify = (name: string) => name.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50)

/** Adds a category (parentId null = main category) or edits one's name, order and visibility. */
export async function adminSaveCategory(input: { id?: string; parentId?: string | null; name: string; sortOrder?: number; isActive?: boolean }): Promise<Result<null>> {
  const supabase = await adminClient()
  if (!supabase) return { data: null, error: "You don't have permission to do that." }
  const name = String(input.name ?? "").trim()
  if (name.length < 1 || name.length > 60) return { data: null, error: "Name must be 1–60 characters." }
  const sort = Number.isInteger(input.sortOrder) ? Number(input.sortOrder) : undefined
  try {
    if (input.id) {
      const values: Record<string, unknown> = { name }
      if (sort !== undefined) values.sort_order = sort
      if (typeof input.isActive === "boolean") values.is_active = input.isActive
      const { error } = await supabase.from("categories").update(values).eq("id", input.id)
      if (error) return { data: null, error: error.code === "23505" ? "A category with that name already exists here." : GENERIC }
    } else {
      let slug = slugify(name)
      if (!slug) return { data: null, error: "Use letters or numbers in the name." }
      if (input.parentId) {
        const { data: parent } = await supabase.from("categories").select("slug").eq("id", input.parentId).maybeSingle()
        if (!parent) return { data: null, error: "That main category wasn't found." }
        slug = `${parent.slug}-${slug}`.slice(0, 80)
      }
      const { error } = await supabase.from("categories").insert({ name, slug, parent_id: input.parentId ?? null, sort_order: sort ?? 100, is_active: true })
      if (error) return { data: null, error: error.code === "23505" ? "A category with that name already exists here." : GENERIC }
    }
    refresh()
    return { data: null, error: null }
  } catch (error) {
    console.error("[category-admin] save crashed", error)
    return { data: null, error: GENERIC }
  }
}

/** Sets which main categories a store appears under (same record, no duplicates). */
export async function adminSetVendorCategories(vendorId: string, categoryIds: string[]): Promise<Result<null>> {
  const supabase = await adminClient()
  if (!supabase) return { data: null, error: "You don't have permission to do that." }
  const wanted = new Set(categoryIds.map(String))
  try {
    const { data: valid, error: vErr } = await supabase.from("categories").select("id").is("parent_id", null).in("id", [...wanted])
    if (vErr) return { data: null, error: GENERIC }
    if ((valid ?? []).length !== wanted.size) return { data: null, error: "One of those categories isn't available." }
    const { data: current, error: cErr } = await supabase.from("vendor_categories").select("category_id").eq("vendor_id", vendorId)
    if (cErr) return { data: null, error: GENERIC }
    const have = new Set((current ?? []).map((r) => r.category_id as string))
    const add = [...wanted].filter((id) => !have.has(id))
    const remove = [...have].filter((id) => !wanted.has(id))
    if (add.length) {
      const { error } = await supabase.from("vendor_categories").insert(add.map((category_id) => ({ vendor_id: vendorId, category_id })))
      if (error) return { data: null, error: GENERIC }
    }
    if (remove.length) {
      const { error } = await supabase.from("vendor_categories").delete().eq("vendor_id", vendorId).in("category_id", remove)
      if (error) return { data: null, error: GENERIC }
    }
    refresh()
    return { data: null, error: null }
  } catch (error) {
    console.error("[category-admin] vendor categories crashed", error)
    return { data: null, error: GENERIC }
  }
}
