"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Eraser, RotateCw, X, ZoomIn } from "lucide-react"
import { ActionButton } from "@/components/dashboard/kit"

const PREVIEW = 300 // css px of the square crop window
export const OUTPUT_SIZE = 1000 // px of the saved square photo

type Src = ImageBitmap | HTMLCanvasElement
type Img = { bitmap: ImageBitmap }

const BACKDROPS = [
  { key: "white", label: "White", color: "#ffffff" },
  { key: "grey", label: "Grey", color: "#e5e5e5" },
  { key: "charcoal", label: "Charcoal", color: "#2b2b2b" },
  { key: "black", label: "Black", color: "#000000" },
] as const

/**
 * Removes a plain background: finds the dominant colour along the photo's border and clears every
 * connected pixel close to it (flood fill from the edges), then softens the cut edge.
 * Works on plain or studio-style backgrounds; busy backgrounds will not cut cleanly.
 */
function removeBackground(img: ImageBitmap, tolerance: number): HTMLCanvasElement | null {
  const max = 1000
  const k = Math.min(1, max / Math.max(img.width, img.height))
  const w = Math.max(1, Math.round(img.width * k))
  const h = Math.max(1, Math.round(img.height * k))
  const c = document.createElement("canvas")
  c.width = w
  c.height = h
  const ctx = c.getContext("2d", { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(img, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, w, h)
  const px = data.data
  const edge: number[] = []
  for (let x = 0; x < w; x++) { edge.push(x, (h - 1) * w + x) }
  for (let y = 0; y < h; y++) { edge.push(y * w, y * w + w - 1) }
  const med = (ch: number) => {
    const v = edge.map((i) => px[i * 4 + ch]).sort((a, b) => a - b)
    return v[Math.floor(v.length / 2)]
  }
  const br = med(0), bg = med(1), bb = med(2)
  const limit = tolerance * tolerance * 3
  const close = (i: number) => {
    const dr = px[i * 4] - br, dg = px[i * 4 + 1] - bg, db = px[i * 4 + 2] - bb
    return dr * dr + dg * dg + db * db <= limit
  }
  const gone = new Uint8Array(w * h)
  const stack: number[] = []
  for (const i of edge) if (!gone[i] && close(i)) { gone[i] = 1; stack.push(i) }
  while (stack.length) {
    const i = stack.pop() as number
    const x = i % w, y = (i - x) / w
    if (x > 0 && !gone[i - 1] && close(i - 1)) { gone[i - 1] = 1; stack.push(i - 1) }
    if (x < w - 1 && !gone[i + 1] && close(i + 1)) { gone[i + 1] = 1; stack.push(i + 1) }
    if (y > 0 && !gone[i - w] && close(i - w)) { gone[i - w] = 1; stack.push(i - w) }
    if (y < h - 1 && !gone[i + w] && close(i + w)) { gone[i + w] = 1; stack.push(i + w) }
  }
  let removed = 0
  for (let i = 0; i < gone.length; i++) {
    if (gone[i]) { px[i * 4 + 3] = 0; removed++; continue }
    const x = i % w, y = (i - x) / w
    const near = (x > 0 && gone[i - 1]) || (x < w - 1 && gone[i + 1]) || (y > 0 && gone[i - w]) || (y < h - 1 && gone[i + w])
    if (near) px[i * 4 + 3] = 140
  }
  // Nothing found, or nearly everything removed: the background is not plain enough.
  if (removed < w * h * 0.02 || removed > w * h * 0.97) return null
  ctx.putImageData(data, 0, 0)
  return c
}

/** Draws the photo into a square canvas of `size` px using the current crop (shared by preview and export). */
function paint(canvas: HTMLCanvasElement, size: number, img: Src, rotation: number, zoom: number, ox: number, oy: number, backdrop = "#ffffff") {
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  canvas.width = size
  canvas.height = size
  ctx.fillStyle = backdrop
  ctx.fillRect(0, 0, size, size)
  const quarter = rotation % 2 === 1
  const w = quarter ? img.height : img.width
  const h = quarter ? img.width : img.height
  const scale = (size / Math.min(w, h)) * zoom
  ctx.save()
  ctx.translate(size / 2 + ox * size, size / 2 + oy * size)
  ctx.rotate((rotation * Math.PI) / 2)
  ctx.scale(scale, scale)
  ctx.drawImage(img, -img.width / 2, -img.height / 2)
  ctx.restore()
}

/** Largest offset (as a fraction of the window) that keeps the crop fully covered by the photo. */
function maxOffset(img: Src, rotation: number, zoom: number) {
  const quarter = rotation % 2 === 1
  const w = quarter ? img.height : img.width
  const h = quarter ? img.width : img.height
  const k = zoom / Math.min(w, h)
  return { x: Math.max(0, (w * k - 1) / 2), y: Math.max(0, (h * k - 1) / 2) }
}

/**
 * Square photo editor: drag to reposition, slider to zoom, rotate, live preview.
 * Saves a 1000x1000 WebP (about 60-120 KB) so free-plan storage and mobile data stay small.
 */
export function ImageEditor({ source, onCancel, onDone }: { source: Blob; onCancel: () => void; onDone: (photo: Blob) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const imgRef = useRef<Img | null>(null)
  const cutoutRef = useRef<HTMLCanvasElement | null>(null)
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [saving, setSaving] = useState(false)
  const [cutout, setCutout] = useState<HTMLCanvasElement | null>(null)
  const [strength, setStrength] = useState(40)
  const [backdrop, setBackdrop] = useState<string>("#ffffff")
  const [bgMessage, setBgMessage] = useState("")

  useEffect(() => {
    let alive = true
    createImageBitmap(source).then((bitmap) => {
      if (!alive) { bitmap.close(); return }
      imgRef.current = { bitmap }
      setReady(true)
    }).catch(() => alive && setFailed(true))
    return () => { alive = false; imgRef.current?.bitmap.close() }
  }, [source])

  const clamp = useCallback((o: { x: number; y: number }, z: number, r: number) => {
    const img = cutoutRef.current ?? imgRef.current?.bitmap
    if (!img) return o
    const m = maxOffset(img, r, z)
    return { x: Math.min(m.x, Math.max(-m.x, o.x)), y: Math.min(m.y, Math.max(-m.y, o.y)) }
  }, [])

  useEffect(() => {
    const c = canvasRef.current
    const img = cutout ?? imgRef.current?.bitmap
    if (!ready || !c || !img) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    paint(c, Math.round(PREVIEW * dpr), img, rotation, zoom, offset.x, offset.y, backdrop)
  }, [ready, zoom, rotation, offset, cutout, backdrop])

  function runRemove(tolerance: number) {
    const img = imgRef.current?.bitmap
    if (!img) return
    const result = removeBackground(img, tolerance)
    cutoutRef.current = result
    setCutout(result)
    setBgMessage(result ? "" : "Couldn't separate this photo from its background. It works best on a plain background. Try a different strength.")
  }
  function clearRemove() { cutoutRef.current = null; setCutout(null); setBgMessage("") }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onCancel])

  function changeZoom(z: number) { setZoom(z); setOffset((o) => clamp(o, z, rotation)) }
  function rotate() { const r = (rotation + 1) % 4; setRotation(r); setOffset(clamp({ x: 0, y: 0 }, zoom, r)) }

  async function save() {
    const img = cutout ?? imgRef.current?.bitmap
    if (!img) return
    setSaving(true)
    const out = document.createElement("canvas")
    paint(out, OUTPUT_SIZE, img, rotation, zoom, offset.x, offset.y, backdrop)
    let blob = await new Promise<Blob | null>((r) => out.toBlob(r, "image/webp", 0.82))
    if (!blob || blob.type !== "image/webp") blob = await new Promise<Blob | null>((r) => out.toBlob(r, "image/jpeg", 0.85))
    setSaving(false)
    if (blob) onDone(blob)
    else setFailed(true)
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 sm:items-center" onClick={(e) => { e.stopPropagation(); onCancel() }}>
      <div role="dialog" aria-modal="true" aria-label="Edit photo" onClick={(e) => e.stopPropagation()} className="max-h-[94dvh] w-full overflow-y-auto rounded-t-2xl bg-card p-5 shadow-xl sm:max-w-sm sm:rounded-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-extrabold text-foreground">Edit photo</h2>
          <button type="button" onClick={onCancel} aria-label="Close" className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"><X aria-hidden="true" className="size-4" /></button>
        </div>
        {failed ? (
          <p className="rounded-xl bg-secondary p-4 text-sm text-foreground">We couldn&apos;t open that photo. Try a JPG or PNG, or take a new picture.</p>
        ) : (
          <>
            <div
              className="relative mx-auto touch-none overflow-hidden rounded-xl border border-border bg-secondary"
              style={{ width: PREVIEW, height: PREVIEW }}
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y } }}
              onPointerMove={(e) => {
                const d = drag.current
                if (!d) return
                setOffset(clamp({ x: d.ox + (e.clientX - d.x) / PREVIEW, y: d.oy + (e.clientY - d.y) / PREVIEW }, zoom, rotation))
              }}
              onPointerUp={() => { drag.current = null }}
              onPointerCancel={() => { drag.current = null }}
            >
              <canvas ref={canvasRef} style={{ width: PREVIEW, height: PREVIEW }} aria-label="Photo preview. Drag to reposition." />
              {!ready ? <div className="absolute inset-0 flex items-center justify-center text-xs text-muted-foreground">Opening photo…</div> : null}
            </div>
            <p className="mt-2 text-center text-[11px] text-muted-foreground">Drag to reposition. Zoom out or tap Fit to show the whole photo. This is exactly how customers will see it.</p>
            <div className="mt-3 flex items-center gap-3">
              <ZoomIn aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <input type="range" min={0.5} max={4} step={0.01} value={zoom} onChange={(e) => changeZoom(Number(e.target.value))} aria-label="Zoom" className="w-full accent-[var(--brand)]" />
              <button type="button" onClick={() => changeZoom(zoom < 1 ? 1 : 0.5)} className="shrink-0 rounded-lg border border-border px-2.5 py-2 text-xs font-bold text-foreground hover:bg-secondary" aria-label={zoom < 1 ? "Fill the card" : "Fit the whole photo"}>{zoom < 1 ? "Fill" : "Fit"}</button>
              <button type="button" onClick={rotate} aria-label="Rotate" className="shrink-0 rounded-lg border border-border p-2 text-foreground hover:bg-secondary"><RotateCw aria-hidden="true" className="size-4" /></button>
            </div>
            <div className="mt-4 rounded-xl border border-border p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-foreground">Background</p>
                <button type="button" onClick={() => (cutout ? clearRemove() : runRemove(strength))} disabled={!ready} className="flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-bold text-foreground hover:bg-secondary disabled:opacity-50">
                  <Eraser aria-hidden="true" className="size-3.5" />{cutout ? "Restore original" : "Remove background"}
                </button>
              </div>
              {cutout ? (
                <div className="mt-3 flex items-center gap-3">
                  <span className="shrink-0 text-[11px] text-muted-foreground">Strength</span>
                  <input type="range" min={10} max={90} step={1} value={strength} onChange={(e) => { const v = Number(e.target.value); setStrength(v); runRemove(v) }} aria-label="Background removal strength" className="w-full accent-[var(--brand)]" />
                </div>
              ) : null}
              {bgMessage ? <p role="status" className="mt-2 text-[11px] text-muted-foreground">{bgMessage}</p> : null}
              <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Backdrop colour">
                {BACKDROPS.map((b) => (
                  <button key={b.key} type="button" role="radio" aria-checked={backdrop === b.color} onClick={() => setBackdrop(b.color)} className={"flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold text-foreground " + (backdrop === b.color ? "border-brand ring-2 ring-brand/30" : "border-border")}>
                    <span aria-hidden="true" className="size-4 rounded-full border border-border" style={{ background: b.color }} />{b.label}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">{cutout ? "Pick a backdrop to put behind the product." : "Backdrop fills any empty space. Remove the background first to place the product on it."}</p>
            </div>
          </>
        )}
        <div className="mt-4 flex gap-2">
          <ActionButton variant="secondary" onClick={onCancel} className="flex-1">Cancel</ActionButton>
          {!failed ? <ActionButton busy={saving} disabled={!ready} onClick={() => void save()} className="flex-1">Use photo</ActionButton> : null}
        </div>
      </div>
    </div>
  )
}
