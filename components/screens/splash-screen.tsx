"use client"

import { useEffect, useState } from "react"
import { BrandLogo } from "@/components/brand/logo"
import { isNativeApp } from "@/lib/native-push"
import { hasSeenOnboarding } from "@/components/screens/onboarding-screen"
import { landingScreen, useApp } from "@/lib/store"

export function SplashScreen() {
  const { navigate, authChecked, isSignedIn, role, cart } = useApp()
  const [timeUp, setTimeUp] = useState(false)

  useEffect(() => {
    // The phone app already showed a branded launch screen, so it doesn't wait as long.
    const t = setTimeout(() => setTimeUp(true), isNativeApp() ? 600 : 2400)
    return () => clearTimeout(t)
  }, [])

  // Signed-in people go straight into the app; first-time visitors see the intro, returning signed-out visitors go to login.
  useEffect(() => {
    if (!timeUp || !authChecked) return
    navigate(isSignedIn ? landingScreen(role, cart.length > 0) : hasSeenOnboarding() ? "auth" : "onboarding")
  }, [timeUp, authChecked, isSignedIn, role, cart.length, navigate])

  return (
    <div className="relative flex h-full min-h-dvh flex-1 flex-col items-center justify-center bg-brand px-8 text-center" style={{ minHeight: "100vh" }}>
      <h1 className="m-0">
        <BrandLogo tone="white" priority className="h-auto w-[min(72vw,300px)]" />
      </h1>
      <p className="mt-4 text-sm font-medium text-brand-foreground/80">
        Campus delivery · ESUT Agbani
      </p>

      <p className="absolute bottom-24 max-w-[240px] text-balance text-sm font-medium text-brand-foreground/80">
        Your campus. Delivered to your doorstep.
      </p>

      <div className="absolute bottom-12 flex items-center gap-1.5">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="h-2 w-2 rounded-full bg-brand-foreground/90"
            style={{
              animation: "fade-in-up 0.6s ease-in-out infinite alternate",
              animationDelay: `${i * 0.18}s`,
            }}
          />
        ))}
      </div>
    </div>
  )
}
