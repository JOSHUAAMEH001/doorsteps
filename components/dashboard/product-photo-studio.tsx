"use client"

import { useEffect, useRef, useState } from "react"
import { ImagePlus, Pencil, Star, Trash2 } from "lucide-react"
import { ImageEditor } from "@/components/dashboard/image-editor"
import { ActionButton } from "@/components/dashboard/kit"
import { uploadEditedPhoto } from "@/lib/menu-media"

type Mode = "collage" | "separate"
type Layout = "feature" | "equal"
type Props = {
  vendorId: string | null
  name: string
  imageUrl: string
  additionalImageUrl: string
  mode: Mode
  onChange: (value: { imageUrl: string; additionalImageUrl: string; mode: Mode }) => void
  onBusyChange: (busy: boolean) => void
  onError: (message: string) => void
}

const MAX_BYTES = 15 * 1024 * 1024
const ACCEPTED = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"])

function tileStyle(index: number, count: number, layout: Layout) {
  if (layout === "feature" && count > 1) {
    if (index === 0) return { gridColumn: "1", gridRow: "1 / span 2" }
    return { gridColumn: "2", gridRow: count === 2 ? "1 / span 2" : String(index) }
  }
  return { gridColumn: `span 1`, gridRow: "1" }
}

async function renderCollage(photos: Blob[], layout: Layout): Promise<Blob | null> {
  if (!photos.length) return null
  const size = 1200
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return null
  ctx.fillStyle = "#ffffff"
  ctx.fillRect(0, 0, size, size)
  const gap = 10
  const zones: { x: number; y: number; w: number; h: number }[] = []
  if (layout === "feature" && photos.length === 2) {
    zones.push({ x: 0, y: 0, w: 770, h: size }, { x: 780, y: 0, w: 420, h: size })
  } else if (layout === "feature" && photos.length === 3) {
    zones.push({ x: 0, y: 0, w: 770, h: size }, { x: 780, y: 0, w: 420, h: 595 }, { x: 780, y: 605, w: 420, h: 595 })
  } else {
    const count = photos.length
    const tileWidth = (size - gap * (count - 1)) / count
    for (let i = 0; i < count; i++) zones.push({ x: i * (tileWidth + gap), y: 0, w: tileWidth, h: size })
  }
  const bitmaps = await Promise.all(photos.map((photo) => createImageBitmap(photo).catch(() => null)))
  if (bitmaps.some((bitmap) => !bitmap)) {
    bitmaps.forEach((bitmap) => bitmap?.close())
    return null
  }
  bitmaps.forEach((bitmap, i) => {
    const zone = zones[i]
    if (bitmap && zone) {
      const scale = Math.min(zone.w / bitmap.width, zone.h / bitmap.height)
      const w = bitmap.width * scale
      const h = bitmap.height * scale
      ctx.drawImage(bitmap, zone.x + (zone.w - w) / 2, zone.y + (zone.h - h) / 2, w, h)
      bitmap.close()
    }
  })
  return new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.88))
}

export function ProductPhotoStudio({ vendorId, name, imageUrl, additionalImageUrl, mode, onChange, onBusyChange, onError }: Props) {
  const [layout, setLayout] = useState<Layout>("feature")
  const [sources, setSources] = useState<Blob[]>([])
  const [editingPhoto, setEditingPhoto] = useState<Blob | null>(null)
  const [editTarget, setEditTarget] = useState<number | null>(null)
  const [collageQueue, setCollageQueue] = useState<File[]>([])
  const [queueIndex, setQueueIndex] = useState(0)
  const [separateTarget, setSeparateTarget] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [sourcePreviews, setSourcePreviews] = useState<string[]>([])
  useEffect(() => { onBusyChange(busy || Boolean(editingPhoto)) }, [busy, editingPhoto, onBusyChange])
  const inputRef = useRef<HTMLInputElement>(null)
  const sourceInputsRef = useRef<(HTMLInputElement | null)[]>([])
  useEffect(() => {
    const urls = sources.map((photo) => URL.createObjectURL(photo))
    setSourcePreviews(urls)
    return () => urls.forEach((url) => URL.revokeObjectURL(url))
  }, [sources])
  const separateInputRef = useRef<HTMLInputElement>(null)
  const separateSlotRef = useRef(0)

  function validate(files: File[]) {
    const valid: File[] = []
    for (const file of files) {
      if (!ACCEPTED.has(file.type)) { onError("Use a JPG, PNG, WebP or HEIC photo."); continue }
      if (file.size > MAX_BYTES) { onError("Each photo must be 15 MB or smaller."); continue }
      valid.push(file)
    }
    return valid
  }

  function startCollage(files: FileList | null) {
    if (!files) return
    const selected = validate(Array.from(files)).slice(0, Math.max(0, 3 - sources.length))
    if (!selected.length) return
    setCollageQueue(selected)
    setQueueIndex(0)
    setEditingPhoto(selected[0])
    setEditTarget(sources.length)
    if (files.length > selected.length) onError("A collage can include up to 3 photos.")
    if (inputRef.current) inputRef.current.value = ""
  }

  function startSeparate(files: FileList | null, slot: number) {
    if (!files?.length) return
    const selected = validate(Array.from(files)).slice(0, 1)
    const file = selected[0]
    if (!file) return
    if (files.length > 1) onError("Choose one photo at a time so each can be edited.")
    setSeparateTarget(slot)
    setEditingPhoto(file)
    if (separateInputRef.current) separateInputRef.current.value = ""
  }

  async function savePhoto(photo: Blob) {
    const target = editTarget
    const isQueued = collageQueue.length > 0 && target !== null && queueIndex < collageQueue.length
    setEditingPhoto(null)
    setBusy(true)
    if (mode === "collage" && target !== null) {
      setSources((current) => {
        const next = [...current]
        next[target] = photo
        return next
      })
      const nextIndex = queueIndex + 1
      if (isQueued && nextIndex < collageQueue.length) {
        setQueueIndex(nextIndex)
        setEditTarget((target ?? 0) + 1)
        setEditingPhoto(collageQueue[nextIndex])
      } else {
        setCollageQueue([])
        setEditTarget(null)
      }
      setBusy(false)
      return
    }
    const slot = separateTarget
    setSeparateTarget(null)
    if (slot === null) { setBusy(false); return }
    if (!vendorId) { onError("Your account isn't linked to a store yet."); setBusy(false); return }
    const result = await uploadEditedPhoto(photo, vendorId)
    if ("error" in result) {
      onError(result.error)
    } else {
      const urls = [imageUrl, additionalImageUrl]
      urls[slot] = result.url
      onChange({ imageUrl: urls[0], additionalImageUrl: urls[1], mode: "separate" })
    }
    setBusy(false)
  }

  async function saveCollage() {
    if (!vendorId || !sources.length) return
    setBusy(true)
    const collage = await renderCollage(sources, layout)
    if (!collage) { onError("We couldn't create that collage. Edit the photos and try again."); setBusy(false); return }
    const result = await uploadEditedPhoto(collage, vendorId)
    if ("error" in result) onError(result.error)
    else onChange({ imageUrl: result.url, additionalImageUrl: "", mode: "collage" })
    setBusy(false)
  }

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-3" aria-label="Product photos">
      <div>
        <h3 className="text-sm font-bold text-foreground">Product photos</h3>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Create one collage from up to 3 edited photos, or keep up to 2 photos separate for customers to browse.</p>
      </div>
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Photo upload mode">
        <button type="button" aria-pressed={mode === "collage"} onClick={() => onChange({ imageUrl, additionalImageUrl, mode: "collage" })} className={`rounded-xl border px-3 py-2.5 text-left text-xs font-bold ${mode === "collage" ? "border-brand bg-brand/10 text-brand" : "border-border text-foreground"}`}>
          Create a collage<span className="mt-1 block font-normal text-muted-foreground">Up to 3 photos · one result</span>
        </button>
        <button type="button" aria-pressed={mode === "separate"} onClick={() => onChange({ imageUrl, additionalImageUrl, mode: "separate" })} className={`rounded-xl border px-3 py-2.5 text-left text-xs font-bold ${mode === "separate" ? "border-brand bg-brand/10 text-brand" : "border-border text-foreground"}`}>
          Upload separately<span className="mt-1 block font-normal text-muted-foreground">Up to 2 customer photos</span>
        </button>
      </div>

      {mode === "collage" ? (
        <>
          <div className={`grid aspect-square overflow-hidden rounded-xl bg-secondary ${layout === "feature" && sources.length > 1 ? "grid-cols-[1.8fr_1fr] grid-rows-2" : sources.length === 2 ? "grid-cols-2" : sources.length === 3 ? "grid-cols-3" : "grid-cols-1"} gap-1.5`}>
            {sources.map((photo, index) => <div key={index} className="relative min-h-0 overflow-hidden bg-background" style={tileStyle(index, sources.length, layout)}>
              {sourcePreviews[index] ? <img src={sourcePreviews[index]} alt={`Collage source ${index + 1}`} className="size-full object-contain" /> : null}
              <input ref={(node) => { sourceInputsRef.current[index] = node }} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" className="sr-only" aria-label={`Replace collage photo ${index + 1}`} onChange={(event) => { const file = event.currentTarget.files?.[0]; const valid = file ? validate([file])[0] : undefined; if (valid) { setEditTarget(index); setEditingPhoto(valid) }; event.currentTarget.value = "" }} />
              <div className="absolute bottom-1 left-1 flex gap-1">
                <button type="button" onClick={() => { setEditTarget(index); setEditingPhoto(photo) }} aria-label={`Edit collage photo ${index + 1}`} className="rounded-md bg-background/90 p-1.5 text-foreground"><Pencil aria-hidden="true" className="size-3.5" /></button>
                <button type="button" onClick={() => sourceInputsRef.current[index]?.click()} aria-label={`Replace collage photo ${index + 1}`} className="rounded-md bg-background/90 p-1.5 text-foreground"><ImagePlus aria-hidden="true" className="size-3.5" /></button>
                <button type="button" onClick={() => setSources((current) => current.filter((_, i) => i !== index))} aria-label={`Remove collage photo ${index + 1}`} className="rounded-md bg-background/90 p-1.5 text-foreground"><Trash2 aria-hidden="true" className="size-3.5" /></button>
              </div>
            </div>)}
            {sources.length === 0 ? <div className="col-span-2 row-span-2 flex flex-col items-center justify-center gap-2 text-xs text-muted-foreground"><ImagePlus aria-hidden="true" className="size-6" />Your collage preview will appear here</div> : null}
          </div>
          {sources.length > 1 ? <div className="flex gap-2" role="group" aria-label="Collage arrangement">
            <button type="button" aria-pressed={layout === "feature"} onClick={() => setLayout("feature")} className={`flex-1 rounded-lg border px-2 py-2 text-xs font-semibold ${layout === "feature" ? "border-brand text-brand" : "border-border text-foreground"}`}>Feature + supporting</button>
            <button type="button" aria-pressed={layout === "equal"} onClick={() => setLayout("equal")} className={`flex-1 rounded-lg border px-2 py-2 text-xs font-semibold ${layout === "equal" ? "border-brand text-brand" : "border-border text-foreground"}`}>Equal panels</button>
          </div> : null}
          <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple className="sr-only" aria-label="Choose collage photos" onChange={(event) => startCollage(event.target.files)} />
          <div className="flex gap-2">
            <ActionButton variant="secondary" disabled={sources.length >= 3 || busy} onClick={() => inputRef.current?.click()} className="flex-1">{sources.length ? "Add photos" : "Choose photos"}</ActionButton>
            {sources.length ? <ActionButton busy={busy} disabled={busy || collageQueue.length > 0} onClick={() => void saveCollage()} className="flex-1">Generate &amp; save collage</ActionButton> : null}
          </div>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            {[imageUrl, additionalImageUrl].map((url, slot) => (
              <div key={slot} className="flex flex-col gap-2">
                <div className="relative aspect-square overflow-hidden rounded-xl bg-secondary">
                  {url ? <img src={url} alt={`${name || "Product"} ${slot ? "additional" : "primary"} photo`} className="size-full object-contain" /> : <div className="flex size-full items-center justify-center text-xs text-muted-foreground">{slot ? "Additional photo" : "Primary photo"}</div>}
                  {url && slot === 0 ? <span className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-background/90 px-2 py-1 text-[10px] font-bold text-foreground"><Star aria-hidden="true" className="size-3" />Primary</span> : null}
                  {url && slot === 1 ? <button type="button" onClick={() => onChange({ imageUrl: additionalImageUrl, additionalImageUrl: imageUrl, mode: "separate" })} className="absolute left-2 top-2 rounded-full bg-background/90 px-2 py-1 text-[10px] font-bold text-foreground">Make primary</button> : null}
                </div>
                <input ref={separateInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" className="sr-only" aria-label={`Choose ${slot ? "additional" : "primary"} product photo`} onChange={(event) => startSeparate(event.target.files, separateSlotRef.current)} />
                <div className="flex gap-2 text-xs font-bold">
                  <button type="button" disabled={busy} onClick={() => { separateSlotRef.current = slot; separateInputRef.current?.click() }} className="text-brand">{url ? "Replace" : slot ? "Add second photo" : "Add primary photo"}</button>
                  {url ? <button type="button" disabled={busy} onClick={() => onChange({ imageUrl: slot ? imageUrl : additionalImageUrl, additionalImageUrl: slot ? "" : "", mode: "separate" })} aria-label={`Remove ${slot ? "additional" : "primary"} photo`} className="text-muted-foreground">Remove</button> : null}
                </div>
              </div>
            ))}
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">Each photo opens the editor before upload. Customers can swipe between saved photos.</p>
        </>
      )}
      {editingPhoto ? <ImageEditor source={editingPhoto} onCancel={() => { setEditingPhoto(null); setEditTarget(null); setSeparateTarget(null); setCollageQueue([]) }} onDone={(photo) => void savePhoto(photo)} /> : null}
    </section>
  )
}
