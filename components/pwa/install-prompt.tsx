"use client"

import { useEffect, useState } from "react"
import Image from "next/image"
import { Share, SquarePlus, X } from "lucide-react"
import { promptInstall, useInstallState } from "@/lib/pwa-install"
import { InstallHelp } from "@/components/pwa/install-help"

/**
 * "Get DOORS on your phone" pop-up.
 *  - Android/desktop Chrome & Edge: the browser's real install prompt (beforeinstallprompt,
 *    captured once in lib/pwa-install so a remount never loses it).
 *  - iPhone/iPad: browsers there have no install API, so it shows "Add to Home Screen" steps.
 *  - No native prompt (e.g. WhatsApp/Instagram/Facebook in-app browsers): "How to install"
 *    opens real instructions (open in Chrome first, then install). Never a fake install button.
 *  - trigger="signed-in": 3 s after a signed-in user reaches home or their role panel.
 *    trigger="engagement": after time on the page plus a tap (landing page, guests).
 *  - Never while `blocked` (checkout, payment, login, active order…), never once installed,
 *    and "Not now" snoozes the pop-up for 14 days. The permanent "Install DOORS" entries
 *    (components/pwa/install-entry) are not affected by the snooze.
 */

const DISMISS_KEY = "doors-install-dismissed-at"
const SNOOZE_MS = 14 * 24 * 60 * 60 * 1000
const ENGAGED_AFTER_MS = 25_000
const SIGNED_IN_AFTER_MS = 3_000

function recentlyDismissed() {
  try { return Date.now() - Number(localStorage.getItem(DISMISS_KEY) ?? 0) < SNOOZE_MS } catch { return false }
}
function rememberDismissal() {
  try { localStorage.setItem(DISMISS_KEY, String(Date.now())) } catch { /* storage unavailable */ }
}

export function InstallPrompt({ blocked = false, trigger = "engagement" }: { blocked?: boolean; trigger?: "engagement" | "signed-in" }) {
  const state = useInstallState()
  const [ready, setReady] = useState(false)
  const [snoozed, setSnoozed] = useState(true)
  const [help, setHelp] = useState(false)
  const [busy, setBusy] = useState(false)

  // Read the snooze once in the browser (localStorage isn't available on the server).
  useEffect(() => {
    const t = window.setTimeout(() => setSnoozed(recentlyDismissed()), 0)
    return () => window.clearTimeout(t)
  }, [])

  // Signed in: show 3 s after reaching an allowed screen (home / role panel). The timer only
  // restarts when that eligibility changes, not on every screen change.
  useEffect(() => {
    if (trigger !== "signed-in" || blocked) return
    const t = window.setTimeout(() => setReady(true), SIGNED_IN_AFTER_MS)
    return () => window.clearTimeout(t)
  }, [trigger, blocked])

  // Engagement: some time on the site AND at least one tap/click. Runs once per page load.
  useEffect(() => {
    if (trigger !== "engagement") return
    let interacted = false
    let timeUp = false
    const check = () => { if (interacted && timeUp) setReady(true) }
    const onInteract = () => { interacted = true; check() }
    const timer = window.setTimeout(() => { timeUp = true; check() }, ENGAGED_AFTER_MS)
    window.addEventListener("pointerdown", onInteract, { passive: true })
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("pointerdown", onInteract)
    }
  }, [trigger])

  function dismiss() {
    rememberDismissal()
    setSnoozed(true)
  }

  async function install() {
    setBusy(true)
    const outcome = await promptInstall()
    setBusy(false)
    if (outcome === "unavailable") { setHelp(true); return }
    if (outcome !== "accepted") rememberDismissal()
    setSnoozed(true)
  }

  const show = ready && !blocked && !snoozed && !state.installed
  if (!show && !help) return null

  return (
    <>
      {show && !help ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[60] flex justify-center px-3 lg:bottom-6">
          <section
            role="dialog"
            aria-modal="false"
            aria-labelledby="install-title"
            className="pointer-events-auto w-full max-w-md rounded-3xl border border-black/5 bg-white p-4 text-[#171717] shadow-[0_24px_60px_-20px_rgb(0_0_0/0.45)] [animation:doors-fade-in_.3s_ease-out]"
          >
            <div className="flex items-start gap-3">
              <Image src="/pwa/icon-192.png" alt="" width={48} height={48} className="size-12 shrink-0 rounded-2xl" />
              <div className="min-w-0 flex-1">
                <h2 id="install-title" className="text-base font-extrabold tracking-tight">Get DOORS on your phone</h2>
                <p className="mt-0.5 text-sm leading-snug text-[#525252]">Your food and groceries, just a tap away. Install DOORS for quicker access and a smoother ordering experience.</p>
              </div>
              <button type="button" onClick={dismiss} aria-label="Close" className="-mr-1 -mt-1 flex size-10 shrink-0 items-center justify-center rounded-xl text-[#737373] hover:bg-[#F3F3F3]">
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>

            {!state.canPrompt && state.platform === "ios" ? (
              <ol className="mt-3 space-y-1.5 rounded-2xl bg-[#F7F7F7] p-3 text-sm text-[#404040]">
                <li className="flex items-center gap-2"><span className="font-bold">1.</span> Tap <Share aria-label="Share" className="size-4 text-[#1F6FEB]" /> <strong>Share</strong> in Safari</li>
                <li className="flex items-center gap-2"><span className="font-bold">2.</span> Choose <SquarePlus aria-hidden="true" className="size-4" /> <strong>Add to Home Screen</strong></li>
              </ol>
            ) : null}

            <div className="mt-3 flex gap-2">
              <button type="button" onClick={dismiss} className="min-h-11 flex-1 rounded-2xl bg-[#F3F3F3] text-sm font-bold text-[#171717]">Not now</button>
              {state.canPrompt ? (
                <button type="button" onClick={() => void install()} disabled={busy} className="min-h-11 flex-1 rounded-2xl bg-[#D71920] text-sm font-extrabold text-white disabled:opacity-70">
                  {busy ? "Opening…" : "Install DOORS"}
                </button>
              ) : state.platform === "ios" ? (
                <button type="button" onClick={dismiss} className="min-h-11 flex-1 rounded-2xl bg-[#171717] text-sm font-extrabold text-white">Got it</button>
              ) : (
                <button type="button" onClick={() => setHelp(true)} className="min-h-11 flex-1 rounded-2xl bg-[#D71920] text-sm font-extrabold text-white">How to install</button>
              )}
            </div>
          </section>
        </div>
      ) : null}
      {help ? <InstallHelp state={state} onClose={() => { setHelp(false); dismiss() }} /> : null}
    </>
  )
}
