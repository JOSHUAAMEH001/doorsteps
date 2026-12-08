"use client"

/**
 * In-app update for the DOORS Android app (1.2 and later): the app downloads the new version
 * itself and opens Android's installer. Older shells don't have this plugin; callers fall back
 * to a normal download link. In a browser this does nothing.
 */
type Updater = {
  install(options: { url: string }): Promise<{ status: "installing" | "needs-permission" }>
  addListener(event: "progress", cb: (p: { percent: number }) => void): Promise<{ remove: () => void }>
}

function updater(): Updater | null {
  if (typeof window === "undefined") return null
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; Plugins?: { AppUpdater?: Updater } } }).Capacitor
  return cap?.isNativePlatform?.() ? cap.Plugins?.AppUpdater ?? null : null
}

export const canUpdateInApp = () => updater() !== null

export type UpdateResult = "installing" | "needs-permission" | "failed"

export async function updateInApp(apkUrl: string, onProgress: (percent: number) => void): Promise<UpdateResult> {
  const plugin = updater()
  if (!plugin) return "failed"
  const listener = await plugin.addListener("progress", (p) => onProgress(p.percent)).catch(() => null)
  try {
    const result = await plugin.install({ url: new URL(apkUrl, window.location.origin).toString() })
    return result.status
  } catch {
    return "failed"
  } finally {
    listener?.remove()
  }
}
