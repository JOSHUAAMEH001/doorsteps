// Run: node --test --experimental-strip-types lib/catalog-photos.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { isSamplePhoto, safeLibraryPhoto, samplePhotoKey } from "./catalog-photos.ts"

const base = "https://proj.supabase.co"
const pub = `${base}/storage/v1/object/public/menu-images/`

test("library photos are sample photos; vendor uploads are not", () => {
  assert.equal(isSamplePhoto(`${pub}catalog/shared/milo-sachet-20g.jpg`), true)
  assert.equal(isSamplePhoto(`${pub}catalog/chika-best/x.jpg`), true)
  assert.equal(isSamplePhoto(`${pub}vendors/abc/photo.jpg`), false)
  assert.equal(isSamplePhoto(`${base}/storage/v1/object/public/avatars/catalog/x.jpg`), false)
  assert.equal(isSamplePhoto(null), false)
  assert.equal(isSamplePhoto(""), false)
})

test("only this project's shared catalogue photos may be copied into drafts", () => {
  assert.equal(safeLibraryPhoto(`${pub}catalog/shared/milo-sachet-20g.jpg`, base), `${pub}catalog/shared/milo-sachet-20g.jpg`)
  assert.equal(safeLibraryPhoto(`${pub}catalog/shared/milo-sachet-20g.jpg`, `${base}/`), `${pub}catalog/shared/milo-sachet-20g.jpg`)
  for (const bad of [
    `https://evil.co/storage/v1/object/public/menu-images/catalog/shared/a.jpg`,
    `${pub}vendors/abc/a.jpg`,
    `${pub}catalog/shared/../vendors/a.jpg`,
    `${pub}catalog/shared/a.jpg?x=1`,
    `${pub}catalog/shared/sub/a.jpg`,
    `${pub}catalog/shared/a.gif`,
    42,
  ]) assert.equal(safeLibraryPhoto(bad, base), null, String(bad))
  assert.equal(safeLibraryPhoto(`${pub}catalog/shared/a.jpg`, undefined), null)
})

test("sample photo key", () => {
  assert.equal(samplePhotoKey(`${pub}catalog/shared/milo-sachet-20g.jpg`), "milo-sachet-20g")
  assert.equal(samplePhotoKey(`${pub}vendors/a/b.jpg`), null)
})
