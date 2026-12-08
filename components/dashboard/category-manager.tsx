"use client"

import { useState } from "react"
import useSWR from "swr"
import { Eye, EyeOff, Plus } from "lucide-react"
import { adminGetCategories, adminSaveCategory, adminSetVendorCategories, type AdminCategory } from "@/app/actions/category-admin"
import { ActionButton, ErrorBanner, Panel } from "@/components/dashboard/kit"

type Notify = (message: string, tone?: "error") => void
const input = "w-full rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-xs font-bold ${on ? "border-brand bg-brand text-white" : "border-border bg-background text-foreground"}`

/** Admin: manage categories and subcategories, and which categories each store appears under. */
export function CategoryManager({ notify }: { notify: Notify }) {
  const { data, isLoading, mutate } = useSWR("admin-categories", () => adminGetCategories(), { revalidateOnFocus: false })
  const cats = data?.data.categories ?? []
  const vendors = data?.data.vendors ?? []
  const mains = cats.filter((c) => !c.parent_id)
  const [newMain, setNewMain] = useState("")
  const [busy, setBusy] = useState<string | null>(null)

  async function run(key: string, task: () => Promise<{ error: string | null }>, done?: string) {
    setBusy(key)
    const res = await task()
    setBusy(null)
    if (res.error) notify(res.error, "error")
    else { if (done) notify(done); await mutate() }
    return !res.error
  }

  return (
    <div className="flex flex-col gap-5">
      {data?.error ? <ErrorBanner message={data.error} /> : null}
      {isLoading ? <p className="text-sm text-muted-foreground">Loading categories…</p> : null}
      <Panel title="Categories and subcategories">
        <div className="flex flex-col gap-5">
          {mains.map((m) => (
            <CategoryBlock key={m.id} main={m} subs={cats.filter((c) => c.parent_id === m.id)} busy={busy} run={run} />
          ))}
          <form
            className="flex gap-2"
            onSubmit={async (e) => { e.preventDefault(); if (await run("new-main", () => adminSaveCategory({ name: newMain, parentId: null }), "Category added.")) setNewMain("") }}
          >
            <input value={newMain} onChange={(e) => setNewMain(e.target.value)} maxLength={60} placeholder="New main category" aria-label="New main category" className={input} />
            <ActionButton type="submit" busy={busy === "new-main"} disabled={!newMain.trim()}><Plus aria-hidden="true" className="size-4" />Add</ActionButton>
          </form>
          <p className="text-[11px] text-muted-foreground">Categories are hidden, never deleted, so products and stores that use them keep working. Hidden categories disappear from the customer app and the vendor library.</p>
        </div>
      </Panel>
      <Panel title="Which categories each store appears under">
        <ul className="flex flex-col gap-4">
          {vendors.map((v) => (
            <li key={v.id}>
              <p className="mb-1.5 text-sm font-bold text-foreground">{v.name}</p>
              <div className="flex flex-wrap gap-2">
                {mains.filter((m) => m.is_active).map((m) => {
                  const on = v.categoryIds.includes(m.id)
                  return (
                    <button
                      key={m.id}
                      type="button"
                      aria-pressed={on}
                      disabled={busy === `v-${v.id}`}
                      onClick={() => void run(`v-${v.id}`, () => adminSetVendorCategories(v.id, on ? v.categoryIds.filter((x) => x !== m.id) : [...v.categoryIds, m.id]), `${v.name} updated.`)}
                      className={chip(on)}
                    >
                      {m.name}
                    </button>
                  )
                })}
              </div>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  )
}

function CategoryBlock({ main, subs, busy, run }: { main: AdminCategory; subs: AdminCategory[]; busy: string | null; run: (key: string, task: () => Promise<{ error: string | null }>, done?: string) => Promise<boolean> }) {
  const [name, setName] = useState(main.name)
  const [newSub, setNewSub] = useState("")
  return (
    <div className="rounded-xl border border-border p-3">
      <div className="flex items-center gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label={`Name of ${main.name}`} className={input} />
        <ActionButton variant="secondary" busy={busy === main.id} disabled={name.trim() === main.name} onClick={() => void run(main.id, () => adminSaveCategory({ id: main.id, name }), "Renamed.")}>Save</ActionButton>
        <VisibilityButton cat={main} busy={busy} run={run} />
      </div>
      <ul className="mt-3 flex flex-wrap gap-2">
        {subs.map((s) => (
          <li key={s.id} className={`flex items-center gap-1 rounded-full border border-border bg-secondary/50 py-1 pl-3 pr-1 text-xs font-semibold ${s.is_active ? "text-foreground" : "text-muted-foreground line-through"}`}>
            {s.name}
            <VisibilityButton cat={s} busy={busy} run={run} small />
          </li>
        ))}
      </ul>
      <form
        className="mt-3 flex gap-2"
        onSubmit={async (e) => { e.preventDefault(); if (await run(`sub-${main.id}`, () => adminSaveCategory({ name: newSub, parentId: main.id }), "Subcategory added.")) setNewSub("") }}
      >
        <input value={newSub} onChange={(e) => setNewSub(e.target.value)} maxLength={60} placeholder={`Add a subcategory to ${main.name}`} aria-label={`New subcategory of ${main.name}`} className={input} />
        <ActionButton type="submit" variant="secondary" busy={busy === `sub-${main.id}`} disabled={!newSub.trim()}>Add</ActionButton>
      </form>
    </div>
  )
}

function VisibilityButton({ cat, busy, run, small }: { cat: AdminCategory; busy: string | null; run: (key: string, task: () => Promise<{ error: string | null }>, done?: string) => Promise<boolean>; small?: boolean }) {
  const Icon = cat.is_active ? Eye : EyeOff
  return (
    <button
      type="button"
      disabled={busy === `vis-${cat.id}`}
      aria-label={cat.is_active ? `Hide ${cat.name}` : `Show ${cat.name}`}
      title={cat.is_active ? "Visible: tap to hide" : "Hidden: tap to show"}
      onClick={() => void run(`vis-${cat.id}`, () => adminSaveCategory({ id: cat.id, name: cat.name, isActive: !cat.is_active }), cat.is_active ? `${cat.name} hidden.` : `${cat.name} is visible.`)}
      className={`flex shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary ${small ? "size-6" : "size-10 border border-border"}`}
    >
      <Icon aria-hidden="true" className="size-4" />
    </button>
  )
}
