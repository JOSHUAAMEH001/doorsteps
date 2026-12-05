"use client"

import { useEffect, useRef, useState } from "react"
import { BadgeCheck, Camera, CheckCircle2, IdCard, Loader2, RotateCcw, UserRound } from "lucide-react"
import { saveMyProfilePhoto, submitMyPassportPhoto } from "@/app/actions/rider-verification"
import type { RiderVerificationStatus } from "@/lib/rider-verification-server"
import { preparePhoto, uploadPhoto, type PhotoKind } from "@/lib/rider-photos"
import { cn } from "@/lib/utils"

/**
 * "Complete your profile": the two photos a rider needs before going online or accepting
 * deliveries. One big button each opens the phone's picker (camera or gallery). Photos are
 * shrunk before upload, progress is shown, and a failed upload keeps the chosen photo so
 * "Try again" doesn't make the rider pick it again.
 */
export function RiderProfileGate({ status, onSaved }: { status: RiderVerificationStatus; onSaved: () => Promise<unknown> | void }) {
  return (
    <section aria-labelledby="complete-profile-title" className="flex flex-col gap-3 rounded-3xl border border-amber-300 bg-amber-50 p-4">
      <div>
        <h2 id="complete-profile-title" className="text-base font-extrabold text-amber-950">Complete your profile</h2>
        <p className="mt-0.5 text-sm text-amber-900">Add both photos to go online and accept deliveries. DOORS uses them to verify you.</p>
      </div>
      <PhotoTile kind="profile" done={Boolean(status.avatarUrl)} preview={status.avatarUrl} onSaved={onSaved} />
      <PhotoTile kind="passport" done={Boolean(status.passportSubmittedAt)} preview={null} onSaved={onSaved} />
      <p className="text-[11px] text-amber-900/80">Your passport photograph is private: only you and DOORS admins can see it.</p>
    </section>
  )
}

type Step = { name: "idle" } | { name: "preparing" } | { name: "uploading"; pct: number } | { name: "saving" } | { name: "done" } | { name: "error"; message: string }

const COPY: Record<PhotoKind, { title: string; hint: string; button: string; replace: string; icon: typeof UserRound }> = {
  profile: { title: "Profile photo", hint: "A clear photo of your face. Customers see it.", button: "Add profile photo", replace: "Change photo", icon: UserRound },
  passport: { title: "Passport photograph", hint: "A clear passport photograph of you, for DOORS to verify you.", button: "Add passport photograph", replace: "Replace passport photograph", icon: IdCard },
}

function PhotoTile({ kind, done, preview, onSaved }: { kind: PhotoKind; done: boolean; preview: string | null; onSaved: () => Promise<unknown> | void }) {
  const copy = COPY[kind]
  const input = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<Step>({ name: "idle" })
  // The chosen, already-shrunk photo is kept so a failed upload can be retried without re-picking.
  const [pending, setPending] = useState<{ blob: Blob; url: string } | null>(null)
  const busy = step.name === "preparing" || step.name === "uploading" || step.name === "saving"

  useEffect(() => () => { if (pending) URL.revokeObjectURL(pending.url) }, [pending])

  async function send(blob: Blob) {
    setStep({ name: "uploading", pct: 0 })
    const uploaded = await uploadPhoto(blob, kind, (pct) => setStep({ name: "uploading", pct }))
    if ("error" in uploaded) { setStep({ name: "error", message: uploaded.error }); return }
    setStep({ name: "saving" })
    const saved = kind === "profile" ? await saveMyProfilePhoto(uploaded.publicUrl ?? "") : await submitMyPassportPhoto(uploaded.path)
    if (!saved.ok) { setStep({ name: "error", message: saved.error ?? "We couldn't save your photo. Please try again." }); return }
    setStep({ name: "done" })
    setPending(null)
    await onSaved()
  }

  async function onPick(file: File | undefined) {
    if (!file) return
    setStep({ name: "preparing" })
    const prepared = await preparePhoto(file, kind)
    if ("error" in prepared) { setStep({ name: "error", message: prepared.error }); return }
    setPending((old) => {
      if (old) URL.revokeObjectURL(old.url)
      return { blob: prepared.blob, url: URL.createObjectURL(prepared.blob) }
    })
    await send(prepared.blob)
  }

  const shown = pending?.url ?? (kind === "profile" ? preview : null)
  const isDone = (done || step.name === "done") && step.name !== "error" && !busy
  const Icon = copy.icon

  return (
    <div className={cn("flex flex-col gap-3 rounded-2xl border bg-white p-3", isDone ? "border-emerald-300" : "border-border")}>
      <div className="flex items-center gap-3">
        <span className={cn("relative flex size-14 shrink-0 items-center justify-center overflow-hidden bg-secondary text-muted-foreground", kind === "profile" ? "rounded-full" : "rounded-xl")}>
          {/* eslint-disable-next-line @next/next/no-img-element -- local preview / user photo */}
          {shown ? <img src={shown} alt="" className="size-full object-cover" /> : <Icon aria-hidden="true" className="size-7" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-sm font-extrabold text-foreground">
            {copy.title}
            {isDone ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700"><CheckCircle2 aria-hidden="true" className="size-3.5" />Done</span> : null}
          </p>
          <p className="text-xs text-muted-foreground">{copy.hint}</p>
        </div>
      </div>

      {step.name === "uploading" || step.name === "saving" || step.name === "preparing" ? (
        <div role="status" aria-live="polite" className="flex flex-col gap-1.5">
          <div className="h-2.5 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
            <div className="h-full rounded-full bg-brand transition-[width] duration-200" style={{ width: `${step.name === "uploading" ? step.pct : step.name === "saving" ? 100 : 5}%` }} />
          </div>
          <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
            {step.name === "preparing" ? "Getting your photo ready…" : step.name === "uploading" ? `Uploading… ${step.pct}%` : "Saving…"}
          </p>
        </div>
      ) : null}

      {step.name === "error" ? (
        <div role="alert" className="flex flex-col gap-2 rounded-xl bg-red-50 p-3">
          <p className="text-xs font-semibold text-red-700">{step.message}</p>
          {pending ? (
            <button type="button" onClick={() => void send(pending.blob)} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-red-600 text-sm font-extrabold text-white">
              <RotateCcw aria-hidden="true" className="size-4" />Try again
            </button>
          ) : null}
        </div>
      ) : null}

      {/* No `capture`: the phone offers both the camera and the gallery. */}
      <input ref={input} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void onPick(f) }} />
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        className={cn(
          "flex min-h-14 items-center justify-center gap-2 rounded-2xl px-4 text-base font-extrabold disabled:opacity-60",
          isDone ? "border border-border bg-background text-foreground" : "bg-brand text-brand-foreground shadow-sm",
        )}
      >
        {isDone ? <BadgeCheck aria-hidden="true" className="size-5" /> : <Camera aria-hidden="true" className="size-5" />}
        {isDone ? copy.replace : pending && step.name === "error" ? "Choose a different photo" : copy.button}
      </button>
    </div>
  )
}
