"use client"

import { ArrowLeft, Bike, Clock, Minus, Plus, Search, Star } from "lucide-react"
import { CatalogImage } from "@/components/app/catalog-image"
import { useEffect, useMemo, useRef, useState } from "react"
import useSWR from "swr"
import { getMenuItems } from "@/app/actions/catalog"
import { formatNaira, type Product } from "@/lib/data"
import { useApp } from "@/lib/store"
import { cn } from "@/lib/utils"
import { PrimaryButton, ScreenHeader } from "@/components/app/ui"
import { rise } from "@/components/auth/auth-ui"

export function VendorScreen() {
  const { params, back, navigate, addToCart, updateQty, cart, vendors, vendorsLoading } = useApp()
  const qtyInCart = useMemo(() => new Map(cart.map((line) => [line.product.id, line.qty])), [cart])
  const vendor = vendors.find((v) => v.id === params.vendorId)
  const { data: menuRows = [], isLoading, error: menuError } = useSWR(
    vendor ? ["menu-items", vendor.id] : null,
    ([, vendorId]) => getMenuItems(vendorId),
  )
  const items = useMemo<Product[]>(
    () => menuRows.map((item) => ({
      id: item.id,
      vendorId: item.vendor_id,
      name: item.name,
      description: item.description ?? "",
      price: item.price,
      image: item.image_url ?? "",
      group: (item as { category?: string | null }).category?.trim() || "Menu",
    })),
    [menuRows],
  )

  const [search, setSearch] = useState("")
  const groups = useMemo(() => {
    const map = new Map<string, typeof items>()
    const q = search.trim().toLowerCase()
    for (const p of items) {
      if (q && !p.name.toLowerCase().includes(q) && !p.group.toLowerCase().includes(q)) continue
      map.set(p.group, [...(map.get(p.group) ?? []), p])
    }
    return Array.from(map.entries())
  }, [items, search])

  const [activeGroup, setActiveGroup] = useState(groups[0]?.[0] ?? "")
  const tabsRef = useRef<HTMLDivElement>(null)
  const groupKey = groups.map(([g]) => g).join("|")

  // Highlight the category whose section is at the top while scrolling.
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return
    const nodes = groups
      .map(([g]) => [g, document.getElementById(`group-${g}`)] as const)
      .filter((entry): entry is readonly [string, HTMLElement] => entry[1] !== null)
    if (nodes.length === 0) return
    const observer = new IntersectionObserver(
      (entries) => {
        const hit = entries.find((e) => e.isIntersecting)
        if (!hit) return
        const found = nodes.find(([, el]) => el === hit.target)
        if (found) setActiveGroup(found[0])
      },
      { rootMargin: "-70px 0px -65% 0px" },
    )
    nodes.forEach(([, el]) => observer.observe(el))
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupKey])

  // Keep the active tab visible in the horizontal bar.
  useEffect(() => {
    const bar = tabsRef.current
    const tab = bar?.querySelector<HTMLElement>('[aria-current="true"]')
    if (bar && tab) bar.scrollTo({ left: tab.offsetLeft - 20, behavior: "smooth" })
  }, [activeGroup])

  if (!vendor) {
    return (
      <div className="flex min-h-full flex-col">
        <ScreenHeader title="Restaurant" />
        {vendorsLoading ? (
          <p role="status" className="p-6 text-sm text-muted-foreground">Loading restaurant…</p>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 px-8 text-center">
            <p className="text-sm font-semibold text-foreground">This restaurant isn&apos;t available right now.</p>
            <div className="w-full max-w-[220px]"><PrimaryButton onClick={() => navigate("home")}>Browse restaurants</PrimaryButton></div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="pb-8">
      {/* Banner */}
      <div className="relative h-52 w-full">
        <CatalogImage name={vendor.name} imageUrl={vendor.image} sizes="(min-width: 1024px) 720px, 100vw" priority fallbackClassName="text-2xl" />
        <div className="absolute inset-0 bg-gradient-to-t from-foreground/60 to-transparent" />
        <div className="absolute inset-x-0 top-0 flex items-center justify-between p-4">
          <button
            type="button"
            onClick={back}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-background/90 text-foreground active:scale-90"
            aria-label="Go back"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Store info */}
      <div className="relative -mt-6 rounded-t-3xl bg-background px-5 pt-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-extrabold tracking-tight text-foreground">
              {vendor.name}
            </h1>
            <p className="mt-0.5 text-sm text-muted-foreground">{vendor.category}</p>
          </div>
          <span
            className={cn(
              "rounded-full px-2.5 py-1 text-[11px] font-bold",
              vendor.isOpen ? "bg-success/10 text-success" : "bg-secondary text-muted-foreground",
            )}
          >
            {vendor.comingSoon ? "Coming soon" : vendor.isOpen ? "Open now" : "Closed"}
          </span>
        </div>

        {vendor.comingSoon ? (
          <p className="mt-4 rounded-2xl bg-foreground px-4 py-3 text-sm font-bold text-background">Coming soon. {vendor.name} hasn&apos;t started taking orders on DOORS yet.</p>
        ) : null}
        <div className="mt-4 grid grid-cols-3 gap-2">
          <InfoStat icon={Star} label={vendor.rating === null ? "No rating" : String(vendor.rating)} sub="Rating" />
          <InfoStat icon={Clock} label={vendor.deliveryMins === null ? "Not listed" : `About ${vendor.deliveryMins} min`} sub="Delivery" />
          <InfoStat icon={Bike} label="Delivery" sub="Fee shown at checkout" />
        </div>


      </div>

      {items.length > 6 ? (
        <div className="px-5 pt-4">
          <div className="flex items-center gap-2 rounded-2xl bg-secondary px-4 py-2.5">
            <Search aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Search ${vendor.name}`} aria-label="Search this store" className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
          </div>
        </div>
      ) : null}

      {/* Category tabs */}
      <div ref={tabsRef} className="no-scrollbar sticky top-0 z-20 mt-4 flex gap-2 overflow-x-auto border-b border-border bg-background px-5 py-3">
        {groups.map(([group]) => (
          <button
            key={group}
            type="button"
            aria-current={activeGroup === group ? "true" : undefined}
            onClick={() => {
              setActiveGroup(group)
              document
                .getElementById(`group-${group}`)
                ?.scrollIntoView({ behavior: "smooth", block: "start" })
            }}
            className={cn(
              "doors-press whitespace-nowrap rounded-full px-4 py-2 text-xs font-semibold transition-colors",
              activeGroup === group
                ? "bg-brand text-brand-foreground"
                : "bg-secondary text-muted-foreground",
            )}
          >
            {group}
          </button>
        ))}
      </div>

      {/* Products */}
      <div className="px-5 pt-5">
        {menuError ? <p role="alert" className="py-12 text-center text-sm text-muted-foreground">Could not load. Please refresh.</p> : null}
        {isLoading ? (
          <div role="status" aria-label="Loading menu items" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index} aria-hidden="true" className="animate-pulse overflow-hidden rounded-3xl border border-border bg-card">
                <div className="aspect-square w-full bg-secondary" />
                <div className="flex flex-col gap-2 p-3">
                  <div className="h-3.5 w-3/4 rounded bg-secondary" />
                  <div className="h-3.5 w-1/3 rounded bg-secondary" />
                </div>
              </div>
            ))}
          </div>
        ) : null}
        {!menuError && !isLoading && groups.length === 0 ? <p className="py-12 text-center text-sm text-muted-foreground">{search.trim() ? "No products match your search." : "No menu items yet."}</p> : null}
        {groups.map(([group, groupItems]) => (
          <section key={group} id={`group-${group}`} className="scroll-mt-16 pb-6">
            <h2 className="mb-3 text-base font-extrabold text-foreground">{group}</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {groupItems.map((p, index) => (
                <div key={p.id} style={rise(Math.min(index, 8))} className="doors-rise flex flex-col overflow-hidden rounded-3xl border border-border bg-card">
                  <button type="button" onClick={() => navigate("product", { productId: p.id })} className="doors-press block text-left" aria-label={`View ${p.name}`}>
                    <div className="relative aspect-square w-full bg-secondary">
                      <CatalogImage name={p.name} imageUrl={p.image} sizes="(min-width: 640px) 33vw, 50vw" priority={index < 2} className="object-cover" fallbackClassName="text-[10px] leading-tight" />
                    </div>
                  </button>
                  <div className="flex flex-1 flex-col p-3">
                    <h3 className="line-clamp-2 min-h-[2.5rem] text-sm font-bold leading-tight text-foreground">{p.name}</h3>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <p className="text-sm font-extrabold tabular-nums text-foreground">{formatNaira(p.price)}</p>
                      {vendor.comingSoon ? null : (
                        <QuantityControl
                          name={p.name}
                          qty={qtyInCart.get(p.id) ?? 0}
                          onAdd={() => addToCart(p, 1)}
                          onRemove={() => updateQty(p.id, (qtyInCart.get(p.id) ?? 0) - 1)}
                        />
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}

/** "+" adds one plate; once in the cart it becomes  − 2 +  so taps show the running count. */
function QuantityControl({ name, qty, onAdd, onRemove }: { name: string; qty: number; onAdd: () => void; onRemove: () => void }) {
  if (qty <= 0) {
    return (
      <button
        type="button"
        onClick={onAdd}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand text-brand-foreground active:scale-90"
        aria-label={`Add ${name} to cart`}
      >
        <Plus className="h-4 w-4" strokeWidth={2.6} />
      </button>
    )
  }
  return (
    <div className="flex h-9 shrink-0 items-center rounded-full bg-brand text-brand-foreground">
      <button type="button" onClick={onRemove} aria-label={`Remove one ${name}`} className="flex h-9 w-9 items-center justify-center rounded-full active:scale-90">
        <Minus className="h-4 w-4" strokeWidth={2.6} />
      </button>
      <span aria-live="polite" aria-label={`${qty} in cart`} className="min-w-5 text-center text-sm font-extrabold tabular-nums">{qty}</span>
      <button type="button" onClick={onAdd} aria-label={`Add another ${name}`} className="flex h-9 w-9 items-center justify-center rounded-full active:scale-90">
        <Plus className="h-4 w-4" strokeWidth={2.6} />
      </button>
    </div>
  )
}

function InfoStat({
  icon: Icon,
  label,
  sub,
}: {
  icon: typeof Star
  label: string
  sub: string
}) {
  return (
    <div className="rounded-2xl bg-secondary px-3 py-2.5 text-center">
      <Icon className="mx-auto h-4 w-4 text-brand" />
      <p className="mt-1 text-xs font-bold text-foreground">{label}</p>
      <p className="text-[10px] text-muted-foreground">{sub}</p>
    </div>
  )
}
