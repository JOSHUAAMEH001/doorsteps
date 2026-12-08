"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { RotateCw, X, ZoomIn } from "lucide-react"
import { ActionButton } from "@/components/dashboard/kit"

const PREVIEW = 300 // css px of the square crop window
export const OUTPUT_SIZE = 1000 // px of the saved square photo

type Img = { bitmap: ImageBitmap }

/** Draws the photo into a square canvas of `size` px using the current crop (shared by preview and export). */
function paint(canvas: HTMLCanvasElement, size: number, img: ImageBitmap, rotation: number, zoom: number, ox: number, oy: number) {
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  canvas.width = size
  canvas.height = size
  ctx.fillStyle = "#fff"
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
function maxOffset(img: ImageBitmap, rotation: number, zoom: number) {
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
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [saving, setSaving] = useState(false)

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
    const img = imgRef.current?.bitmap
    if (!img) return o
    const m = maxOffset(img, r, z)
    return { x: Math.min(m.x, Math.max(-m.x, o.x)), y: Math.min(m.y, Math.max(-m.y, o.y)) }
  }, [])

  useEffect(() => {
    const c = canvasRef.current
    const img = imgRef.current?.bitmap
    if (!ready || !c || !img) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    paint(c, Math.round(PREVIEW * dpr), img, rotation, zoom, offset.x, offset.y)
  }, [ready, zoom, rotation, offset])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onCancel])

  function changeZoom(z: number) { setZoom(z); setOffset((o) => clamp(o, z, rotation)) }
  function rotate() { const r = (rotation + 1) % 4; setRotation(r); setOffset(clamp({ x: 0, y: 0 }, zoom, r)) }

  async function save() {
    const img = imgRef.current?.bitmap
    if (!img) return
    setSaving(true)
    const out = document.createElement("canvas")
    paint(out, OUTPUT_SIZE, img, rotation, zoom, offset.x, offset.y)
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
