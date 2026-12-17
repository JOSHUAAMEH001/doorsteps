// Run: node --test scripts/
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { duplicateKey, planImport, stableUuid, suggestionRow, validateCatalog } from "./catalog-import-lib.mjs"

const catalog = JSON.parse(readFileSync(new URL("../data/chika-best-catalog.json", import.meta.url), "utf8"))
const clone = () => JSON.parse(JSON.stringify(catalog))

test("the shipped catalogue validates", () => {
  const { items, categories } = validateCatalog(catalog)
  assert.equal(items.length, 15)
  assert.ok(categories.size > 0)
})

test("validation rejects unsafe or incomplete items", () => {
  const bad = clone()
  bad.items[0].key = "../evil"
  bad.items[1].title = "Rice (estimate, review)"
  bad.items[2].image = { status: "ok" } // no photo, not flagged
  bad.items[5].image.sourceUrl = "https://evil.example.com/a.jpg"
  bad.items[6].image.credit = ""
  bad.items[7].estimatedPriceNgn = { min: 0, max: 10 }
  bad.items[8].brand = ""
  assert.throws(() => validateCatalog(bad), (e) => {
    for (const s of ["unsafe key", "review note", "needs-authentic-photo", "allowlist", "attribution", "estimatedPriceNgn", "brand"]) assert.match(e.message, new RegExp(s))
    return true
  })
})

test("validation rejects duplicate title+size inside the file", () => {
  const dup = clone()
  dup.items.push({ ...dup.items[0], key: "another-key" })
  assert.throws(() => validateCatalog(dup), /same title and size/)
})

test("ids are deterministic", () => {
  assert.equal(stableUuid("a"), stableUuid("a"))
  assert.notEqual(stableUuid("a"), stableUuid("b"))
  assert.match(stableUuid("a"), /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
})

test("plan skips existing rows (case-insensitive) so a re-run inserts and uploads nothing", () => {
  const { items } = validateCatalog(catalog)
  const cats = new Map(items.map((i) => [i.categorySlug, { id: `id-${i.categorySlug}`, is_active: true }]))
  const first = planImport(items, cats, new Set())
  assert.equal(first.insert.length, items.length)
  const existing = new Set(first.insert.map(({ item, categoryId }) => duplicateKey(categoryId, item.title.toUpperCase(), ` ${item.size} `)))
  const second = planImport(items, cats, existing)
  assert.equal(second.insert.length, 0)
  assert.equal(second.skip.length, items.length)
})

test("plan reports missing or inactive categories", () => {
  const { items } = validateCatalog(catalog)
  const cats = new Map([[items[0].categorySlug, { id: "x", is_active: false }]])
  const plan = planImport(items, cats, new Set())
  assert.ok(plan.missingCategories.includes(items[0].categorySlug))
})

test("rows never carry a price, vendor or availability; photo credit kept out of description", () => {
  const { items } = validateCatalog(catalog)
  for (const item of items) {
    const row = suggestionRow(item, "cat", null)
    for (const k of ["price", "vendor_id", "is_available", "stock"]) assert.ok(!(k in row), `${k} present`)
    assert.ok(!/photo|credit|CC BY/i.test(row.description), `${item.key} description mentions the photo`)
    assert.equal(row.evidence, "suggestion")
    assert.ok(row.source_note.startsWith(item.image?.credit ? "PHOTO_CREDIT:" : "PHOTO_PENDING:"))
  }
})
