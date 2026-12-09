"use client"

import Image from "next/image"
import { useState } from "react"
import { PrimaryButton } from "@/components/app/ui"
import { useApp } from "@/lib/store"
import { cn } from "@/lib/utils"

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
  const isLast = index === slides.length - 1
  const slide = slides[index]

  return (
    <div className="flex h-full flex-col px-6 pb-8 pt-4">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => navigate("auth")}
          className="doors-press rounded-full px-4 py-2 text-sm font-semibold text-muted-foreground hover:bg-secondary"
        >
          Skip
        </button>
      </div>

      <div
        key={index}
        className="doors-rise flex flex-1 flex-col items-center justify-center"
      >
        <div className="relative flex h-64 w-64 items-center justify-center rounded-[2.5rem] bg-secondary">
          <Image
            src={slide.image || "/placeholder.svg"}
            alt={slide.title}
            width={220}
            height={220}
            className="h-56 w-56 object-contain"
            priority
          />
        </div>
        <h2 className="mt-10 text-balance text-center text-2xl font-extrabold tracking-tight text-foreground">
          {slide.title}
        </h2>
        <p className="mt-3 max-w-[300px] text-pretty text-center text-sm leading-relaxed text-muted-foreground">
          {slide.body}
        </p>
      </div>

      <div className="mb-8 flex items-center justify-center gap-2">
        {slides.map((_, i) => (
          <span
            key={i}
            className={cn(
              "h-2 rounded-full transition-all",
              i === index ? "w-6 bg-brand" : "w-2 bg-border",
            )}
          />
        ))}
      </div>

      <PrimaryButton
        onClick={() => (isLast ? navigate("auth") : setIndex((i) => i + 1))}
      >
        {isLast ? "Get Started" : "Next"}
      </PrimaryButton>
    </div>
  )
}
