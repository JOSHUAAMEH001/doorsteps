"use client"

import { useEffect, useMemo, useState } from "react"
import useSWR from "swr"
import { CheckCircle2, Library, X } from "lucide-react"
import {
  getVendorCatalog,
  vendorAddFromSuggestions,
  vendorAddStarterMenu,
  vendorCountUnusedDrafts,
  vendorDeleteUnusedDrafts,
  vendorSetBusinessCategories,
  type CatalogCategory,
} from "@/app/actions/vendor-catalog"
import { ActionButton, EmptyState, ErrorBanner, Panel, SearchInput } from "@/components/dashboard/kit"

/** Loads the category tree and the suggestion library (cached; only fetched when a panel opens). */
function useCatalog(enabled: boolean) {
  return useSWR(enabled ? "vendor-catalog" : null, () => getVendorCatalog(), { revalidateOnFocus: false })
}

const chip = (active: boolean) =>
  `shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors ${active ? "border-brand bg-brand text-white" : "border-border bg-background text-foreground hover:bg-secondary"}`

/** "Add from library": search, filter by category and subcategory, tick several, add as drafts. */
export function SuggestionPicker({ existingNames, onClose, onAdded, onError }: { existingNames: string[]; onClose: () => void; onAdded: (message: string) => Promise<void>; onError: (message: string) => void }) {
  const { data, isLoading } = useCatalog(true)
  const catalog = data?.data
  const [main, setMain] = useState<string | null>(null)
  const [sub, setSub] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [starting, setStarting] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  // The library follows the store's own categories (a restaurant without Groceries never sees groceries).
  // A store that hasn't picked categories yet sees everything.
  const mine = useMemo(() => new Set(catalog?.vendorCategoryIds ?? []), [catalog])
  const mains = useMemo(() => (catalog?.categories ?? []).filter((c) => !c.parent_id && (mine.size === 0 || mine.has(c.id))), [catalog, mine])
  const subs = useMemo(() => (catalog?.categories ?? []).filter((c) => c.parent_id === main), [catalog, main])
  const parentOf = useMemo(() => new Map((catalog?.categories ?? []).map((c) => [c.id, c.parent_id])), [catalog])
  const have = useMemo(() => new Set(existingNames.map((n) => n.trim().toLowerCase())), [existingNames])
  const q = query.trim().toLowerCase()

  const inMyCategories = useMemo(() => (catalog?.suggestions ?? []).filter((s) => {
    const parent = parentOf.get(s.category_id) ?? s.category_id
    return mine.size === 0 || mine.has(parent)
  }), [catalog, parentOf, mine])
  const labelOf = (s: { title: string; size: string | null }) => (s.size ? `${s.title} ${s.size}` : s.title)
  const isOnMenu = (s: { title: string; size: string | null }) => have.has(labelOf(s).trim().toLowerCase()) || have.has(s.title.trim().toLowerCase())
  const starterCount = useMemo(() => inMyCategories.filter((s) => !isOnMenu(s)).length, [inMyCategories, have]) // eslint-disable-line react-hooks/exhaustive-deps

  const list = useMemo(() => inMyCategories.filter((s) => {
    const parent = parentOf.get(s.category_id) ?? s.category_id
    if (main && parent !== main) return false
    if (sub && s.category_id !== sub) return false
    return !q || s.title.toLowerCase().includes(q) || (s.brand ?? "").toLowerCase().includes(q)
  }).slice(0, 200), [inMyCategories, parentOf, main, sub, q])

  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })

  async function add() {
    setBusy(true)
    const result = await vendorAddFromSuggestions([...picked])
    setBusy(false)
    if (result.error) { onError(result.error); return }
    const { added, skipped } = result.data
    await onAdded(`${added} product${added === 1 ? "" : "s"} added as drafts${skipped ? ` (${skipped} already on your menu)` : ""}. Set a price on each, then make it available.`)
  }

  async function addStarter() {
    if (mine.size === 0) { onError("Choose your store categories first (Where customers find you)."); return }
    if (!window.confirm(`Add ${starterCount} DOORS library product${starterCount === 1 ? "" : "s"} from your categories as drafts?\n\nThey stay hidden from customers until you set your own price and make each one available. You can delete the ones you don't sell.`)) return
    setStarting(true)
    const result = await vendorAddStarterMenu()
    setStarting(false)
    if (result.error) { onError(result.error); return }
    const { added, skipped } = result.data
    await onAdded(added ? `Starter menu added: ${added} draft${added === 1 ? "" : "s"}${skipped ? ` (${skipped} already on your menu)` : ""}. Set a price on each, then make it available.` : "Everything in the starter menu is already on your menu.")
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Add from library" onClick={(e) => e.stopPropagation()} className="flex max-h-[92dvh] w-full flex-col rounded-t-2xl bg-card shadow-xl sm:max-w-lg sm:rounded-2xl">
        <div className="flex items-center justify-between p-5 pb-3">
          <div>
            <h2 className="text-base font-extrabold text-foreground">Add from library</h2>
            <p className="text-[11px] text-muted-foreground">Suggestions only. Added items stay hidden until you set your own price and make them available.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"><X aria-hidden="true" className="size-4" /></button>
        </div>
        <div className="flex flex-col gap-2.5 px-5 pb-3">
          {mine.size > 0 && starterCount > 0 ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-secondary/40 p-3">
              <p className="text-[11px] leading-snug text-muted-foreground"><strong className="block text-xs text-foreground">Use DOORS starter menu</strong>{starterCount === 1 ? "Add the 1 product" : `Add all ${starterCount} products`} from your categories as hidden drafts.</p>
              <ActionButton variant="secondary" busy={starting} disabled={busy} onClick={() => void addStarter()} className="shrink-0">Add all</ActionButton>
            </div>
          ) : null}
          {mine.size === 0 && !isLoading ? <p className="text-[11px] text-muted-foreground">Tip: choose your store categories (Where customers find you) to see only products you sell.</p> : null}
          <SearchInput value={query} onChange={setQuery} placeholder="Search products…" />
          <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
            <button type="button" className={chip(!main)} onClick={() => { setMain(null); setSub(null) }}>All</button>
            {mains.map((c) => <button key={c.id} type="button" className={chip(main === c.id)} onClick={() => { setMain(c.id); setSub(null) }}>{c.name}</button>)}
          </div>
          {main && subs.length > 0 ? (
            <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
              <button type="button" className={chip(!sub)} onClick={() => setSub(null)}>All {mains.find((c) => c.id === main)?.name}</button>
              {subs.map((c) => <button key={c.id} type="button" className={chip(sub === c.id)} onClick={() => setSub(c.id)}>{c.name}</button>)}
            </div>
          ) : null}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto border-t border-border">
          {data?.error ? <div className="p-4"><ErrorBanner message={data.error} /></div> : null}
          {isLoading ? <p className="p-6 text-center text-sm text-muted-foreground">Loading library…</p> : null}
          {!isLoading && !data?.error && list.length === 0 ? <EmptyState icon={Library} title="No matching products" body="Try another search, or add your own product with “Add item”." /> : null}
          <ul>
            {list.map((s) => {
              const label = labelOf(s)
              const onMenu = isOnMenu(s)
              const on = picked.has(s.id)
              return (
                <li key={s.id} className="border-b border-border">
                  <label className={`flex items-center gap-3 px-5 py-3 ${onMenu ? "opacity-50" : "cursor-pointer hover:bg-secondary/50"}`}>
                    <input type="checkbox" disabled={onMenu} checked={on} onChange={() => toggle(s.id)} className="size-4 accent-[var(--brand)]" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-foreground">{label}</span>
                      {s.brand || onMenu ? <span className="block truncate text-[11px] text-muted-foreground">{onMenu ? "Already on your menu" : s.brand}</span> : null}
                    </span>
                    {on ? <CheckCircle2 aria-hidden="true" className="size-4 text-brand" /> : null}
                  </label>
                </li>
              )
            })}
          </ul>
        </div>
        <div className="flex gap-2 p-5 pt-3">
          <ActionButton variant="secondary" onClick={onClose} className="flex-1">Cancel</ActionButton>
          <ActionButton busy={busy} disabled={picked.size === 0 || starting} onClick={() => void add()} className="flex-1">{picked.size ? `Add ${picked.size} as drafts` : "Pick products"}</ActionButton>
        </div>
      </div>
    </div>
  )
}

/** Store section card: pick every main category the store belongs to (one store, listed under all of them). */
export function BusinessCategoriesCard({ notify, onMenuChanged }: { notify: (message: string, tone?: "error") => void; onMenuChanged?: () => void }) {
  const { data, isLoading, mutate } = useCatalog(true)
  const catalog = data?.data
  const mains = useMemo(() => (catalog?.categories ?? []).filter((c: CatalogCategory) => !c.parent_id), [catalog])
  const [sel, setSel] = useState<Set<string> | null>(null)
  const [busy, setBusy] = useState(false)
  const current = sel ?? new Set(catalog?.vendorCategoryIds ?? [])
  const dirty = sel !== null

  function toggle(id: string) {
    const n = new Set(current)
    if (n.has(id)) n.delete(id); else n.add(id)
    setSel(n)
  }
  async function save() {
    const removed = (catalog?.vendorCategoryIds ?? []).filter((id) => !current.has(id))
    setBusy(true)
    const result = await vendorSetBusinessCategories([...current])
    if (result.error) { setBusy(false); notify(result.error, "error"); return }
    setSel(null)
    await mutate()
    if (removed.length) await offerDraftCleanup(removed)
    else notify("Store categories saved.")
    setBusy(false)
  }

  /** After removing a category, offer to delete the unused drafts (hidden, no price) left in it. */
  async function offerDraftCleanup(removed: string[]) {
    const names = removed.map((id) => mains.find((c) => c.id === id)?.name).filter(Boolean).join(", ")
    const count = await vendorCountUnusedDrafts(removed)
    if (count.error || count.data === 0) { notify("Store categories saved."); return }
    const ok = window.confirm(`Store categories saved.\n\nYou have ${count.data} unused draft product${count.data === 1 ? "" : "s"} (hidden, no price) in ${names}. Delete ${count.data === 1 ? "it" : "them"}?\n\nProducts you have priced, published or sold are kept.`)
    if (!ok) { notify("Store categories saved. Your drafts were kept (hidden from customers)."); return }
    const res = await vendorDeleteUnusedDrafts(removed)
    if (res.error) { notify(`Store categories saved. ${res.error}`, "error"); return }
    const { deleted, kept } = res.data
    notify(`Store categories saved. ${deleted} draft${deleted === 1 ? "" : "s"} deleted${kept ? `; ${kept} kept because ${kept === 1 ? "it was" : "they were"} changed or ordered` : ""}.`)
    onMenuChanged?.()
  }

  return (
    <Panel title="Where customers find you" icon={Library}>
      {isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : data?.error ? <ErrorBanner message={data.error} /> : (
        <div className="flex flex-col gap-3">
          <p className="text-xs text-muted-foreground">Your store appears under every category you pick. It stays one store, with one menu. The product library shows products from these categories only.</p>
          <div className="flex flex-wrap gap-2">
            {mains.map((c) => <button key={c.id} type="button" aria-pressed={current.has(c.id)} onClick={() => toggle(c.id)} className={chip(current.has(c.id))}>{c.name}</button>)}
          </div>
          {dirty ? <div><ActionButton busy={busy} disabled={current.size === 0} onClick={() => void save()}>Save categories</ActionButton></div> : null}
        </div>
      )}
    </Panel>
  )
}

/** Category picker for one product: main category groups with their subcategories. Sets category_id and the legacy name. */
export function ProductCategorySelect({ value, onChange, className }: { value: string; onChange: (id: string, name: string) => void; className: string }) {
  const { data } = useCatalog(true)
  const cats = data?.data?.categories ?? []
  const mains = cats.filter((c) => !c.parent_id)
  if (cats.length === 0) return null
  return (
    <label className="text-xs font-semibold text-muted-foreground">
      Product category
      <select
        value={value}
        onChange={(e) => onChange(e.target.value, cats.find((c) => c.id === e.target.value)?.name ?? "")}
        className={className}
      >
        <option value="">Not set</option>
        {mains.map((m) => {
          const kids = cats.filter((c) => c.parent_id === m.id)
          return kids.length ? (
            <optgroup key={m.id} label={m.name}>{kids.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</optgroup>
          ) : <option key={m.id} value={m.id}>{m.name}</option>
        })}
      </select>
    </label>
  )
}
