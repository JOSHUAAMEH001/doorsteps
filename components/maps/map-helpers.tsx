"use client"

import { useEffect, useRef, useState } from "react"
import type { Map as LeafletMap, TileLayer as LeafletTileLayer } from "leaflet"
import { TileLayer, useMap } from "react-leaflet"

/**
 * Leaflet measures its container once, when the map is created. If the container was still
 * animating in, hidden (background tab) or later resized/rotated, Leaflet keeps the old size and
 * only a patch of tiles is drawn; the rest stays grey. This re-measures whenever that can happen.
 * Render it inside a <MapContainer>.
 */
export function MapSizeFix() {
  const map = useMap()

  useEffect(() => {
    let frame = 0
    let timer = 0
    const refresh = () => {
      // The map may already be gone if the screen changed.
      try {
        map.invalidateSize({ pan: false })
      } catch {
        /* map removed */
      }
    }

    // After the first layout, and again once screen transitions have settled.
    frame = window.requestAnimationFrame(refresh)
    timer = window.setTimeout(refresh, 300)

    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => refresh()) : null
    observer?.observe(map.getContainer())

    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh()
    }
    window.addEventListener("resize", refresh)
    window.addEventListener("orientationchange", refresh)
    document.addEventListener("visibilitychange", onVisibility)

    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      observer?.disconnect()
      window.removeEventListener("resize", refresh)
      window.removeEventListener("orientationchange", refresh)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [map])

  return null
}

/**
 * Runs a camera move (setView / flyTo / fitBounds) only once the map has a real size.
 * On a zero-size map (hidden, or a screen still sliding in) Leaflet computes NaN coordinates
 * and throws "Invalid LatLng object: (NaN, NaN)", which crashes the whole screen.
 * Returns a cleanup function for useEffect.
 */
export function moveWhenSized(map: LeafletMap, move: () => void) {
  const run = () => {
    try {
      move()
    } catch (error) {
      // A failed camera move must never take the page down.
      console.warn("[map] camera move skipped", error)
    }
  }
  const size = map.getSize()
  if (size.x > 0 && size.y > 0) {
    run()
    return () => {}
  }
  const onResize = () => {
    const next = map.getSize()
    if (next.x > 0 && next.y > 0) {
      map.off("resize", onResize)
      run()
    }
  }
  // MapSizeFix's invalidateSize() fires "resize" once the container has a size.
  map.on("resize", onResize)
  return () => {
    map.off("resize", onResize)
  }
}

const OSM_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
/** Manual retries allowed before we stop offering the button. Nothing retries automatically. */
const MAX_RETRIES = 3

/**
 * OpenStreetMap tiles with a visible failure state. When tiles fail and none load, shows
 * "Map couldn't load. Check your connection" with a Retry button (never retries on its own).
 * Render it inside a <MapContainer>.
 */
export function SafeTileLayer() {
  const layerRef = useRef<LeafletTileLayer | null>(null)
  const failedTiles = useRef(0)
  const [failed, setFailed] = useState(false)
  const [retries, setRetries] = useState(0)

  function retry() {
    if (retries >= MAX_RETRIES) return
    failedTiles.current = 0
    setFailed(false)
    setRetries((n) => n + 1)
    layerRef.current?.redraw()
  }

  return (
    <>
      <TileLayer
        ref={layerRef}
        attribution={OSM_ATTRIBUTION}
        url={OSM_URL}
        eventHandlers={{
          tileerror: () => {
            failedTiles.current += 1
            // One stray tile can fail; a few failures with nothing loaded means the map is blank.
            if (failedTiles.current >= 2) setFailed(true)
          },
          tileload: () => {
            failedTiles.current = 0
            setFailed(false)
          },
        }}
      />
      {failed ? (
        <div className="pointer-events-none absolute inset-x-0 top-2 z-[1000] flex justify-center pl-12 pr-2">
          <div role="alert" className="pointer-events-auto flex items-center gap-2 rounded-xl bg-background/95 px-3 py-2 text-xs font-medium text-foreground shadow-md">
            <span>Map couldn&apos;t load. Check your connection</span>
            {retries < MAX_RETRIES ? (
              <button type="button" onClick={retry} className="rounded-lg bg-brand px-2.5 py-1 text-xs font-bold text-brand-foreground">
                Retry
              </button>
            ) : (
              <span className="text-muted-foreground">· try again later</span>
            )}
          </div>
        </div>
      ) : null}
    </>
  )
}
