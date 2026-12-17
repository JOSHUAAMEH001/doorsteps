'use server'

import { unstable_cache } from 'next/cache'
import { createClient } from '@/lib/supabase/server'

export async function getVendors(category?: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const loadCachedVendors = unstable_cache(
    async () => {
      let query = supabase
        .from('vendors')
        .select('id, name, category, image_url, rating, delivery_minutes, is_active, coming_soon')
        .eq('is_active', true)
        .order('name')
      if (category) query = query.eq('category', category)
      const { data, error } = await query
      if (error) {
        console.error("[catalog] Failed to load vendors", error)
        throw new Error("Could not load. Please refresh.")
      }
      return data ?? []
    },
    ['catalog-vendors', user?.id ?? 'anonymous', category ?? 'all'],
    // Tagged so the admin Store editor can refresh it immediately after an edit.
    { revalidate: 60, tags: ['catalog-vendors'] },
  )
  return loadCachedVendors()
}

export async function getMenuItem(id: string) {
  const supabase = await createClient()
  const columns = 'id, vendor_id, name, description, price, image_url, is_available'
  const withGallery = await supabase
    .from('menu_items')
    .select(`${columns}, video_url, image_mode, additional_image_url`)
    .eq('id', id)
    .eq('is_available', true)
    .single()
  let data = withGallery.data
  let error = withGallery.error
  if (error?.code === '42703') {
    const withVideo = await supabase.from('menu_items').select(`${columns}, video_url`).eq('id', id).eq('is_available', true).single()
    if (withVideo.error?.code === '42703') {
      const legacy = await supabase.from('menu_items').select(columns).eq('id', id).eq('is_available', true).single()
      data = legacy.data ? { ...legacy.data, video_url: null, image_mode: 'separate', additional_image_url: null } : null
      error = legacy.error
    } else {
      data = withVideo.data ? { ...withVideo.data, image_mode: 'separate', additional_image_url: null } : null
      error = withVideo.error
    }
  }
  if (error) {
    console.error("[catalog] Failed to load menu item", error)
    throw new Error("Could not load. Please refresh.")
  }
  return data
}

export async function getMenuItems(vendorId: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('menu_items')
    .select('id, vendor_id, name, description, price, image_url, is_available, category')
    .eq('vendor_id', vendorId)
    .eq('is_available', true)
    .order('price', { ascending: true })
  if (error) {
    console.error("[catalog] Failed to load menu items", error)
    throw new Error("Could not load. Please refresh.")
  }
  return data ?? []
}

export async function getMyOrders() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []
  const { data, error } = await supabase
    .from('orders')
    .select('id, order_code, vendor_id, total, status, created_at, vendors(name), order_items(item_name, unit_price, quantity)')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return data ?? []
}

export type BrowseCategory = { id: string; name: string; parentId: string | null; vendorIds: string[] }

/**
 * Categories for the customer category bar. A main category lists every store linked to it
 * (one store can sit in several); a subcategory lists the stores with an available product in it.
 * Returns an empty list on any failure so the app falls back to its fixed categories.
 */
export async function getCategoryBrowse(): Promise<BrowseCategory[]> {
  const supabase = await createClient()
  const [cats, links, items] = await Promise.all([
    supabase.from('categories').select('id, name, parent_id').eq('is_active', true).order('sort_order').order('name'),
    supabase.from('vendor_categories').select('vendor_id, category_id').limit(2000),
    supabase.from('menu_items').select('vendor_id, category_id').eq('is_available', true).not('category_id', 'is', null).limit(5000),
  ])
  if (cats.error || links.error || items.error) {
    console.error('[catalog] category browse failed', cats.error ?? links.error ?? items.error)
    return []
  }
  const byCategory = new Map<string, Set<string>>()
  for (const row of [...(links.data ?? []), ...(items.data ?? [])]) {
    if (!row.category_id) continue
    const set = byCategory.get(row.category_id) ?? new Set<string>()
    set.add(row.vendor_id)
    byCategory.set(row.category_id, set)
  }
  const rows = cats.data ?? []
  return rows.map((c) => {
    const ids = new Set(byCategory.get(c.id) ?? [])
    // A main category also includes stores that sell something in one of its subcategories.
    if (!c.parent_id) for (const s of rows) if (s.parent_id === c.id) for (const v of byCategory.get(s.id) ?? []) ids.add(v)
    return { id: c.id, name: c.name, parentId: c.parent_id, vendorIds: [...ids] }
  })
}
