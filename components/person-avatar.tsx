/* eslint-disable @next/next/no-img-element */
import { cn } from "@/lib/utils"

/** A person's photo, or their first initial when they have none (or the photo fails to load). */
export function PersonAvatar({ url, name, className }: { url?: string | null; name?: string | null; className?: string }) {
  const initial = (name?.trim()?.[0] ?? "?").toUpperCase()
  return (
    <span className={cn("relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-soft text-sm font-extrabold text-brand", className)}>
      {initial}
      {url ? (
        <img
          src={url}
          alt=""
          loading="lazy"
          className="absolute inset-0 size-full object-cover"
          onError={(e) => { e.currentTarget.style.display = "none" }}
        />
      ) : null}
    </span>
  )
}
