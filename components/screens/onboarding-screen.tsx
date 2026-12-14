"use client"

import Image from "next/image"
import { useRef, useState } from "react"
import { PrimaryButton } from "@/components/app/ui"
import { useApp } from "@/lib/store"
import { cn } from "@/lib/utils"

export const ONBOARDING_SEEN_KEY = "doors-intro-seen"

/** UI hint only (never proof of sign-in): lets returning visitors skip the intro. */
export function markOnboardingSeen() {
  try { localStorage.setItem(ONBOARDING_SEEN_KEY, "1") } catch { /* private mode: intro just shows again */ }
}
export function hasSeenOnboarding() {
  try { return localStorage.getItem(ONBOARDING_SEEN_KEY) === "1" } catch { return false }
}

const slides = [
  {
    image: "/onboarding-delivery.png",
    title: "Delivery to your doorstep",
    body: "Order food, groceries and more from stores near ESUT Agbani, and we bring it to you.",
  },
  {
    image: "/onboarding-vendors.png",
    title: "Local stores in one app",
    body: "Restaurants, supermarkets and local businesses around you, all in one place.",
  },
  {
    image: "/onboarding-track.png",
    title: "Track your order live",
    body: "Follow your rider in real time and know exactly when your order will arrive.",
  },
]

export function OnboardingScreen() {
  const { navigate } = useApp()
  const [index, setIndex] = useState(0)
  const touchX = useRef<number | null>(null)
  const isLast = index === slides.length - 1
  const slide = slides[index]

  function finish(mode: "login" | "signup") {
    markOnboardingSeen()
    navigate("auth", mode === "signup" ? { authMode: "signup" } : {})
  }

  return (
    <div
      className="flex h-full min-h-0 flex-col px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-[max(0.5rem,env(safe-area-inset-top))]"
      onTouchStart={(e) => { touchX.current = e.touches[0].clientX }}
      onTouchEnd={(e) => {
        if (touchX.current === null) return
        const dx = e.changedTouches[0].clientX - touchX.current
        touchX.current = null
        if (dx < -50) setIndex((i) => Math.min(slides.length - 1, i + 1))
        else if (dx > 50) setIndex((i) => Math.max(0, i - 1))
      }}
    >
      <div className="flex min-h-11 justify-end">
        {!isLast ? (
          <button type="button" onClick={() => finish("login")} className="doors-press rounded-full px-4 py-2 text-sm font-semibold text-muted-foreground hover:bg-secondary">
            Skip
          </button>
        ) : null}
      </div>

      <div key={index} className="doors-rise flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto overscroll-contain py-2">
        <div className="relative flex size-[min(16rem,30dvh)] shrink-0 items-center justify-center rounded-[2.5rem] bg-secondary">
          <Image src={slide.image || "/placeholder.svg"} alt={slide.title} width={220} height={220} className="size-[85%] object-contain" priority />
        </div>
        <h2 className="mt-[clamp(1rem,4dvh,2.5rem)] text-balance text-center text-2xl font-extrabold tracking-tight text-foreground">{slide.title}</h2>
        <p className="mt-3 max-w-[300px] text-pretty text-center text-sm leading-relaxed text-muted-foreground">{slide.body}</p>
      </div>

      <div className="mb-[clamp(0.75rem,3dvh,2rem)] mt-2 flex shrink-0 items-center justify-center gap-2" role="tablist" aria-label="Intro steps">
        {slides.map((_, i) => (
          <button key={i} type="button" role="tab" aria-selected={i === index} aria-label={`Step ${i + 1}`} onClick={() => setIndex(i)} className="flex h-6 items-center">
            <span className={cn("h-2 rounded-full transition-[width,background-color] duration-200", i === index ? "w-6 bg-brand" : "w-2 bg-border")} />
          </button>
        ))}
      </div>

      {isLast ? (
        <div className="flex flex-col gap-3 doors-pop">
          <PrimaryButton onClick={() => finish("signup")}>Create account</PrimaryButton>
          <button type="button" onClick={() => finish("login")} className="min-h-12 rounded-2xl px-4 text-sm font-bold text-foreground hover:bg-secondary">
            I already have an account
          </button>
        </div>
      ) : (
        <PrimaryButton onClick={() => setIndex((i) => i + 1)}>Next</PrimaryButton>
      )}
    </div>
  )
}
