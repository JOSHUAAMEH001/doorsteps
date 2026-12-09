"use client"

import { Search, SlidersHorizontal, X } from "lucide-react"
import { rise } from "@/components/auth/auth-ui"
import { useEffect, useMemo, useState } from "react"
import useSWR from "swr"
import { getCategoryBrowse, getVendors } from "@/app/actions/catalog"
import { ScreenHeader, Pill } from "@/components/app/ui"
import { VendorCard, VendorCardSkeleton } from "@/components/app/cards"
import { categories, type CategoryId, type Vendor } from "@/lib/data"
import { useApp } from "@/lib/store"

type SortKey = "recommended" | "rating" | "delivery"

const sortOptions: { key: SortKey; label: string }[] = [
  { key: "recommended", label: "Recommended" },
  { key: "rating", label: "Top rated" },
  { key: "delivery", label: "Fastest delivery" },
]

export function VendorsScreen() {
  const { params } = useApp()
  const initial = (params.category as string) || "food"
  const [category, setCategory] = useState<string>(initial)
  const [subCategory, setSubCategory] = useState<string | null>(null)
  const { data: vendorRows = [], isLoading: vendorsLoading, error: vendorsError } = useSWR(
    ["vendors-by-category", "all"],
    () => getVendors(),
  )
  const { data: browse = [] } = useSWR("category-browse", () => getCategoryBrowse(), { revalidateOnFocus: false })
  const mainCats = useMemo(() => browse.filter((c) => !c.parentId), [browse])
  // Tabs: every main category from the database, then the services that aren't product categories.
  // Food and Groceries keep their original keys so links into this screen still work.
  const tabs = useMemo(() => {
    if (mainCats.length === 0) return categories.map((c) => ({ key: c.id as string, label: c.label, description: c.description, dbId: null as string | null }))
    const fromDb = mainCats.map((c) => {
      const lower = c.name.toLowerCase()
      return { key: lower === "food" || lower === "groceries" ? lower : `db:${c.id}`, label: c.name, description: `${c.name} stores`, dbId: c.id as string | null }
    })
    const services = categories.filter((c) => c.id === "errands" || c.id === "waybill").map((c) => ({ key: c.id as string, label: c.label, description: c.description, dbId: null as string | null }))
    return [...fromDb, ...services]
  }, [mainCats])
  const activeTab = tabs.find((t) => t.key === category) ?? tabs[0]
  const subCats = useMemo(() => (activeTab?.dbId ? browse.filter((c) => c.parentId === activeTab.dbId) : []), [browse, activeTab])
  const vendors = useMemo<Vendor[]>(() => vendorRows.map((vendor) => ({
    id: vendor.id,
    name: vendor.name,
    category: String(vendor.category).toLowerCase() as CategoryId,
    image: vendor.image_url ?? "",
    rating: vendor.rating,
    deliveryMins: vendor.delivery_minutes,
    deliveryFee: null,
    isOpen: vendor.is_active,
  })), [vendorRows])
  const [query, setQuery] = useState(() => params.searchQuery ?? "")
  const [sort, setSort] = useState<SortKey>("recommended")
  useEffect(() => {
    setQuery(params.searchQuery ?? "")
  }, [params.searchQuery])
  const [showFilter, setShowFilter] = useState(false)
  const activeCategory = activeTab

  const list = useMemo(() => {
    const dbCat = activeTab?.dbId ? mainCats.find((c) => c.id === activeTab.dbId) : undefined
    const sub = subCategory ? browse.find((c) => c.id === subCategory) : undefined
    let items = vendors.filter((vendor) => {
      const legacyMatch = vendor.category === activeTab?.label.toLowerCase() || vendor.category === category
      const linked = dbCat ? dbCat.vendorIds.includes(vendor.id) : false
      if (!(legacyMatch || linked)) return false
      return sub ? sub.vendorIds.includes(vendor.id) : true
    })
    const search = query.trim().toLowerCase()
    if (search) {
      items = items.filter((vendor) =>
        vendor.name.toLowerCase().includes(search) || vendor.category.toLowerCase().includes(search),
      )
    }
    return [...items].sort((a, b) => {
      if (sort === "rating") return (b.rating ?? -1) - (a.rating ?? -1)
      if (sort === "delivery") return (a.deliveryMins ?? Infinity) - (b.deliveryMins ?? Infinity)
      return a.name.localeCompare(b.name)
    })
  }, [activeTab, category, subCategory, browse, mainCats, query, sort, vendors])

  return (
    <div className="pb-8">
      <ScreenHeader title={activeCategory?.label} subtitle={activeCategory?.description} />
      <div className="sticky top-[57px] z-20 space-y-3 border-b border-border bg-background px-5 py-3">
        <div className="flex items-center gap-2">
          <div className="flex flex-1 items-center gap-2 rounded-2xl bg-secondary px-4 py-2.5">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={`Search ${(activeCategory?.label ?? "stores").toLowerCase()}...`}
              className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowFilter((value) => !value)}
            className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand text-brand-foreground"
            aria-label="Filters"
          >
            <SlidersHorizontal className="h-5 w-5" />
          </button>
        </div>
        <div className="no-scrollbar flex gap-2 overflow-x-auto">
          {tabs.map((item) => (
            <Pill key={item.key} active={item.key === activeTab?.key} onClick={() => { setCategory(item.key); setSubCategory(null) }}>
              {item.label}
            </Pill>
          ))}
        </div>
        {subCats.length > 0 ? (
          <div className="no-scrollbar flex gap-2 overflow-x-auto">
            <Pill active={subCategory === null} onClick={() => setSubCategory(null)}>All</Pill>
            {subCats.map((item) => (
              <Pill key={item.id} active={subCategory === item.id} onClick={() => setSubCategory(item.id)}>{item.name}</Pill>
            ))}
          </div>
        ) : null}
        {showFilter ? (
          <div className="rounded-2xl border border-border bg-card p-3">
            <p className="mb-2 text-xs font-bold text-foreground">Sort by</p>
            <div className="flex flex-wrap gap-2">
              {sortOptions.map((option) => (
                <Pill key={option.key} active={sort === option.key} onClick={() => setSort(option.key)}>
                  {option.label}
                </Pill>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <div className="space-y-4 px-5 pt-4">
        {vendorsError ? <p role="alert" className="py-8 text-center text-sm text-muted-foreground">Could not load. Please refresh.</p> : null}
        {vendorsLoading ? <div className="flex flex-col gap-4"><VendorCardSkeleton /><VendorCardSkeleton /><VendorCardSkeleton /></div> : null}
        {!vendorsError && !vendorsLoading && list.length > 0 ? <p className="text-xs font-medium text-muted-foreground">{list.length} vendors near you</p> : null}
        <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 xl:grid-cols-3">
          {!vendorsError && !vendorsLoading && list.map((vendor, index) => <div key={vendor.id} style={rise(Math.min(index, 8))} className="doors-rise doors-press"><VendorCard vendor={vendor} priority={index === 0} /></div>)}
        </div>
        {!vendorsError && !vendorsLoading && list.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-16 text-center">
            <X className="h-8 w-8 text-muted-foreground" />
            <p className="text-sm font-semibold text-foreground">No vendors yet</p>
            <p className="text-xs text-muted-foreground">{subCategory ? "No store has products in this section yet." : "There are no active vendors in this category."}</p>
          </div>
        ) : null}
      </div>
    </div>
  )
}
