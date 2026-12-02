"use client"

import { useEffect, useRef, useState } from "react"
import Image from "next/image"
import { Copy, EllipsisVertical, ExternalLink, Share, SquarePlus, X } from "lucide-react"
import type { InstallState } from "@/lib/pwa-install"

/**
 * Real, step-by-step install instructions for browsers without a native install prompt.
 * Nothing here pretends to install the app: every button either copies the link, opens the
 * page in Chrome (Android in-app browsers) or closes the sheet.
 */
export function InstallHelp({ state, onClose }: { state: InstallState; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle")

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  const link = typeof window !== "undefined" ? window.location.origin : "https://www.doorsteps.com.ng"
  // Android: ask the system to open this site in Chrome (falls back to the site itself).
  const chromeIntent = `intent://${link.replace(/^https?:\/\//, "")}/#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(link)};end`

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link)
      setCopied("copied")
    } catch {
      setCopied("failed")
    }
  }

  const step = "flex items-start gap-2.5"
  const num = "flex size-6 shrink-0 items-center justify-center rounded-full bg-[#171717] text-xs font-extrabold text-white"

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center p-3 sm:items-center">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/45" />
      <section role="dialog" aria-modal="true" aria-labelledby="install-help-title" className="relative w-full max-w-md rounded-3xl bg-white p-5 text-[#171717] shadow-2xl">
        <div className="flex items-start gap-3">
          <Image src="/pwa/icon-192.png" alt="" width={44} height={44} className="size-11 shrink-0 rounded-2xl" />
          <div className="min-w-0 flex-1">
            <h2 id="install-help-title" className="text-base font-extrabold tracking-tight">Install DOORS</h2>
            <p className="mt-0.5 text-sm text-[#525252]">Add DOORS to your home screen to open it like an app.</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="-mr-1 -mt-1 flex size-10 shrink-0 items-center justify-center rounded-xl text-[#737373] hover:bg-[#F3F3F3]">
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>

        {state.platform === "in-app" ? (
          <>
            <p className="mt-4 rounded-2xl bg-[#FFF7E6] p-3 text-sm font-semibold text-[#7A4B00]">
              {state.android ? "Open in Chrome first." : "Open in Safari first."}{" "}Apps like WhatsApp, Instagram and Facebook open links in their own browser, which can&apos;t install apps.
            </p>
            <ol className="mt-3 space-y-2.5 text-sm text-[#404040]">
              <li className={step}><span className={num}>1</span><span>Tap the <EllipsisVertical aria-label="menu" className="inline size-4 align-text-bottom" /> or <strong>…</strong> menu at the top or bottom of this screen.</span></li>
              <li className={step}><span className={num}>2</span><span>Choose <strong>{state.android ? "Open in Chrome" : "Open in Safari"}</strong> (or <strong>Open in browser</strong>).</span></li>
              <li className={step}><span className={num}>3</span><span>Then tap <strong>Install DOORS</strong> again from your profile or menu.</span></li>
            </ol>
            <div className="mt-4 grid gap-2">
              {state.android ? (
                <a href={chromeIntent} className="flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-[#D71920] text-sm font-extrabold text-white">
                  <ExternalLink aria-hidden="true" className="size-4" />Open in Chrome
                </a>
              ) : null}
              <button type="button" onClick={() => void copyLink()} className="flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-[#F3F3F3] text-sm font-bold">
                <Copy aria-hidden="true" className="size-4" />{copied === "copied" ? "Link copied" : "Copy link"}
              </button>
              {copied === "copied" ? <p role="status" className="text-center text-xs text-[#525252]">Paste it into {state.android ? "Chrome" : "Safari"}&apos;s address bar.</p> : null}
              {copied === "failed" ? <p role="alert" className="text-center text-xs text-[#B91C1C]">Couldn&apos;t copy. The address is {link.replace(/^https?:\/\//, "")}</p> : null}
            </div>
          </>
        ) : state.platform === "ios" ? (
          <ol className="mt-4 space-y-2.5 text-sm text-[#404040]">
            <li className={step}><span className={num}>1</span><span>Open this page in <strong>Safari</strong>.</span></li>
            <li className={step}><span className={num}>2</span><span>Tap <Share aria-label="Share" className="inline size-4 align-text-bottom text-[#1F6FEB]" /> <strong>Share</strong> (at the bottom or top of the screen).</span></li>
            <li className={step}><span className={num}>3</span><span>Scroll down and choose <SquarePlus aria-hidden="true" className="inline size-4 align-text-bottom" /> <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</span></li>
          </ol>
        ) : (
          <ol className="mt-4 space-y-2.5 text-sm text-[#404040]">
            <li className={step}><span className={num}>1</span><span>Open this page in <strong>Chrome</strong>. If you came from WhatsApp, tap its <strong>⋮</strong> menu and choose <strong>Open in Chrome</strong>.</span></li>
            <li className={step}><span className={num}>2</span><span>Tap the <EllipsisVertical aria-label="three-dot" className="inline size-4 align-text-bottom" /> menu in Chrome.</span></li>
            <li className={step}><span className={num}>3</span><span>Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>, then <strong>Install</strong>.</span></li>
          </ol>
        )}

        <button type="button" onClick={onClose} className="mt-4 min-h-11 w-full rounded-2xl bg-[#171717] text-sm font-extrabold text-white">Done</button>
      </section>
    </div>
  )
}
