"use client"

import {
  Bell,
  Bike,
  ChevronRight,
  MapPin,
  Package,
  Search,
  Sandwich,
  Shirt,
  ShoppingBasket,
  Tag,
  Truck,
  Utensils,
} from "lucide-react"
import useSWR from "swr"
import { getCategoryBrowse } from "@/app/actions/catalog"
import { VendorCard, VendorCardSkeleton, VendorTile, VendorTileSkeleton } from "@/components/app/cards"
import { LoadingState } from "@/components/app/ui"
import { categories, formatNaira, type CategoryId } from "@/lib/data"
import { useApp } from "@/lib/store"
import { isTrackable } from "@/lib/order-status"

const ACTIVE_LABEL: Record<string, string> = {
  pending: "Waiting for the vendor",
  confirmed: "Being prepared",
  assigned: "Rider assigned",
  picked_up: "Order on the way",
}

const categoryIcons: Record<CategoryId, typeof Utensils> = {
  food: Utensils,
  groceries: ShoppingBasket,
  errands: Package,
  waybill: Truck,
}

/** Icon for a database category by name; unknown names get a neutral tag. */
function iconForCategory(name: string) {
  const n = name.toLowerCase()
  if (n.includes("food")) return Utensils
  if (n.includes("grocer")) return ShoppingBasket
  if (n.includes("fashion")) return Shirt
  if (n.includes("quick") || n.includes("snack")) return Sandwich
  return Tag
}

export function HomeScreen() {
  const { data: browse = [] } = useSWR("category-browse", () => getCategoryBrowse(), { revalidateOnFocus: false })
  const dbTiles = browse.filter((c) => !c.parentId).map((c) => {
    const lower = c.name.toLowerCase()
    return { key: lower === "food" || lower === "groceries" ? lower : `db:${c.id}`, label: c.name, Icon: iconForCategory(c.name) }
  })
  const serviceTiles = categories.filter((c) => c.id === "errands" || c.id === "waybill").map((c) => ({ key: c.id as string, label: c.label, Icon: categoryIcons[c.id] }))
  const tiles = dbTiles.length > 0
    ? [...dbTiles, ...serviceTiles]
    : categories.map((c) => ({ key: c.id as string, label: c.label, Icon: categoryIcons[c.id] }))
  const { navigate, userName, vendors, vendorsLoading, vendorsError, orders, ordersLoading, isAdmin } = useApp()
  const activeOrder = orders.find((o) => isTrackable(o.status))

  return (
    <div className="pb-6">
      {/* Header */}
      <div className="bg-brand px-5 pb-6 pt-6 text-brand-foreground">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-brand-foreground/80">
              Delivering around
            </p>
            <p className="mt-0.5 flex items-center gap-1 text-sm font-bold">
              <MapPin className="h-4 w-4" /> ESUT and Agbani
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate("notifications")}
            className="relative flex h-10 w-10 items-center justify-center rounded-full bg-brand-foreground/15"
          >
            <Bell className="h-5 w-5" />
            <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-brand-foreground" />
          </button>
        </div>

        <h1 className="mt-5 text-2xl font-extrabold tracking-tight">
          Hi {userName}, what would you like today?
        </h1>

        <button
          type="button"
          onClick={() => navigate("vendors", { category: "food" })}
          className="mt-4 flex w-full items-center gap-3 rounded-2xl bg-background px-4 py-3.5 text-left lg:hidden"
        >
          <Search className="h-5 w-5 text-muted-foreground" />
          <span className="text-sm text-muted-foreground">
            Search food, groceries, vendors...
          </span>
        </button>
      </div>

      {isAdmin ? (
        <section className="px-5 pt-5">
          <button
            type="button"
            onClick={() => navigate("adminDashboard")}
            className="flex w-full items-center justify-between rounded-2xl border border-brand/20 bg-brand-soft p-4 text-left"
            aria-label="Open admin panel"
          >
            <span>
              <span className="block text-sm font-extrabold text-foreground">Admin panel</span>
              <span className="mt-1 block text-xs text-muted-foreground">Manage orders, riders and delivery performance</span>
            </span>
            <ChevronRight className="h-5 w-5 text-brand" />
          </button>
        </section>
      ) : null}

      {/* Categories */}
      <section className="px-5 pt-6">
        <div className="no-scrollbar -mx-5 flex gap-3 overflow-x-auto px-5">
          {tiles.map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => navigate("vendors", { category: key })}
              className="flex w-[4.5rem] shrink-0 flex-col items-center gap-2"
            >
              <span className="flex h-16 w-full items-center justify-center rounded-2xl bg-brand-soft text-brand">
                <Icon className="h-6 w-6" />
              </span>
              <span className="line-clamp-2 text-center text-xs font-semibold leading-tight text-foreground">{label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Active order tracker */}
      {activeOrder ? (
        <section className="px-5 pt-6">
          <button
            type="button"
            onClick={() => navigate("tracking", { vendorId: activeOrder.vendorId ?? undefined, orderCode: activeOrder.id })}
            className="flex w-full items-center gap-3 rounded-3xl border border-brand/20 bg-brand-soft p-4 text-left"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand text-brand-foreground">
              <Bike className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-foreground">
                {ACTIVE_LABEL[activeOrder.status] ?? "Track your order"}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {activeOrder.vendorName} • {activeOrder.id}
              </p>
            </div>
            <ChevronRight className="h-5 w-5 text-brand" />
          </button>
        </section>
      ) : null}

      {/* Popular vendors */}
      <section className="pt-7">
        <div className="px-5">
          <SectionHeader
            title="Popular vendors"
            onSeeAll={() => navigate("vendors", { category: "food" })}
          />
        </div>
        <div className="no-scrollbar flex gap-3 overflow-x-auto px-5 pt-3">
          {vendorsError ? <p role="alert" className="px-1 py-4 text-sm text-muted-foreground">Could not load. Please refresh.</p> : null}
          {vendorsLoading ? Array.from({ length: 4 }, (_, index) => <VendorTileSkeleton key={index} />) : null}
          {!vendorsLoading && !vendorsError && vendors.length === 0 ? <p className="px-1 py-4 text-sm text-muted-foreground">No active vendors available yet.</p> : null}
          {!vendorsError && vendors.slice(0, 4).map((v, index) => (
            <VendorTile key={v.id} vendor={v} priority={index === 0} />
          ))}
        </div>
      </section>

      {/* Featured restaurants */}
      <section className="px-5 pt-7">
        <SectionHeader
          title="Featured restaurants"
          onSeeAll={() => navigate("vendors", { category: "food" })}
        />
        <div className="mt-3 space-y-4">
          {vendorsError ? <p role="alert" className="text-sm text-muted-foreground">Could not load. Please refresh.</p> : null}
          {vendorsLoading ? <div className="flex flex-col gap-4"><VendorCardSkeleton /><VendorCardSkeleton /><VendorCardSkeleton /></div> : null}
          {!vendorsError && !vendorsLoading && vendors.filter((v) => v.category === "food").length === 0 ? <p className="text-sm text-muted-foreground">No active vendors available yet.</p> : null}
          {!vendorsError && !vendorsLoading && vendors
            .filter((v) => v.category === "food")
            .slice(0, 3)
            .map((v, index) => (
              <VendorCard key={v.id} vendor={v} priority={index === 0} />
            ))}
        </div>
      </section>

      {/* Recent orders */}
      <section className="px-5 pt-7">
        <SectionHeader
          title="Recent orders"
          onSeeAll={() => navigate("orders")}
        />
        <div className="mt-3 space-y-3">
          {ordersLoading ? <LoadingState label="Loading your recent orders..." className="py-6" /> : null}
          {!ordersLoading && orders.length === 0 ? (
            <button
              type="button"
              onClick={() => navigate("vendors", { category: "food" })}
              className="flex w-full items-center gap-3 rounded-3xl border border-dashed border-border bg-card p-4 text-left transition hover:border-brand/40 hover:bg-brand-soft/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand">
                <Utensils className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-foreground">Ready for your first delivery?</span>
                <span className="mt-1 block text-xs text-muted-foreground">Browse nearby vendors to get started.</span>
              </span>
              <ChevronRight aria-hidden="true" className="h-5 w-5 shrink-0 text-brand" />
            </button>
          ) : null}
          {!ordersLoading ? orders.slice(0, 2).map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() =>
                isTrackable(o.status)
                  ? navigate("tracking", { vendorId: o.vendorId ?? undefined, orderCode: o.id })
                  : navigate("orders")
              }
              className="flex w-full items-center gap-3 rounded-3xl border border-border bg-card p-3.5 text-left transition hover:border-brand/30 hover:bg-secondary/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-secondary text-foreground">
                <Utensils className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-foreground">{o.vendorName}</span>
                <span className="block truncate text-xs text-muted-foreground">{o.items.length} item(s) • {formatNaira(o.total)}</span>
              </span>
              <span className="text-xs font-semibold text-brand">Reorder</span>
            </button>
          )) : null}
        </div>
      </section>
    </div>
  )
}

function SectionHeader({
  title,
  onSeeAll,
}: {
  title: string
  onSeeAll?: () => void
}) {
  return (
    <div className="flex items-center justify-between">
      <h2 className="text-lg font-extrabold tracking-tight text-foreground">
        {title}
      </h2>
      {onSeeAll ? (
        <button
          type="button"
          onClick={onSeeAll}
          className="text-xs font-bold text-brand"
        >
          See all
        </button>
      ) : null}
    </div>
  )
}
