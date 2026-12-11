"use client"

import { useId, type InputHTMLAttributes, type ReactNode } from "react"
import { LoaderCircle } from "lucide-react"
import { BrandLogo } from "@/components/brand/logo"
import { cn } from "@/lib/utils"

/** Staggered entrance: item `i` rises 60ms after the previous one. */
export const rise = (i: number) => ({ "--i": i }) as React.CSSProperties

/** One layout for every sign-in screen: logo, large heading, quiet subtitle, generous spacing. */
export function AuthPage({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-background px-6 pb-8 pt-10 sm:justify-center">
      <div className="doors-rise" style={rise(0)}>
        <BrandLogo tone="red" className="h-8" priority />
      </div>
      <header className="mt-12">
        <h1 className="doors-rise text-balance text-[2rem] font-extrabold leading-[1.1] tracking-tight text-foreground" style={rise(1)}>{title}</h1>
        {subtitle ? <p className="doors-rise mt-3 text-pretty text-base leading-relaxed text-muted-foreground" style={rise(2)}>{subtitle}</p> : null}
      </header>
      <div className="mt-8 flex flex-1 flex-col sm:flex-none">{children}</div>
      {footer ? <div className="doors-rise mt-6" style={rise(7)}>{footer}</div> : null}
    </main>
  )
}

export function AuthField({ label, trailing, hint, className, ...props }: { label: string; trailing?: ReactNode; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-2 block text-sm font-semibold text-foreground">{label}</label>
      <div className="relative">
        <input
          id={id}
          aria-describedby={hint ? `${id}-hint` : undefined}
          {...props}
          className={cn(
            "h-14 w-full rounded-2xl border border-input bg-secondary/60 px-4 text-base font-medium text-foreground outline-none transition placeholder:font-normal placeholder:text-muted-foreground/70 read-only:text-muted-foreground focus-visible:border-brand focus-visible:bg-background focus-visible:ring-4 focus-visible:ring-brand/10",
            trailing ? "pr-14" : "",
          )}
        />
        {trailing ? <div className="absolute inset-y-0 right-2 flex items-center">{trailing}</div> : null}
      </div>
      {hint ? <p id={`${id}-hint`} className="mt-2 text-xs leading-relaxed text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

export function AuthAlert({ tone, children }: { tone: "error" | "success"; children: ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      aria-live={tone === "error" ? "assertive" : "polite"}
      className={cn(
        "rounded-2xl px-4 py-3 text-sm font-semibold",
        tone === "success" ? "bg-success-soft text-success" : "bg-destructive/8 text-destructive",
      )}
    >
      {children}
    </p>
  )
}

export function AuthButton({ busy, busyLabel, children, variant = "primary", ...props }: { busy?: boolean; busyLabel?: string; variant?: "primary" | "secondary" | "ghost" } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      disabled={props.disabled || busy}
      className={cn(
        "doors-press flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-base font-bold outline-none transition focus-visible:ring-4 focus-visible:ring-brand/20 disabled:opacity-60",
        variant === "primary" && "bg-brand text-brand-foreground hover:brightness-95",
        variant === "secondary" && "border border-border bg-background text-foreground hover:bg-secondary",
        variant === "ghost" && "text-brand hover:bg-brand-soft",
        props.className,
      )}
    >
      {busy ? <><LoaderCircle aria-hidden="true" className="size-5 animate-spin" />{busyLabel ?? "Please wait..."}</> : children}
    </button>
  )
}
