import type { Metadata } from "next"
import Link from "next/link"
import { BrandLogo } from "@/components/brand/logo"
import catalog from "@/data/chika-best-catalog.json"

export const metadata: Metadata = {
  title: "Photo credits | DOORS",
  description: "Credits for the sample product photos in the DOORS product library.",
}

type CatalogItem = { key: string; title: string; image?: { sourceUrl?: string; sourcePage?: string; credit?: string } }

// Server component: only titles, credits and source links are rendered. Nothing else from the
// catalogue file (such as estimated prices or review notes) is sent to the browser.
const credited = (catalog.items as CatalogItem[])
  .filter((item) => item.image?.sourceUrl && item.image.credit)
  .map((item) => ({ key: item.key, title: item.title, credit: item.image!.credit!, page: item.image!.sourcePage ?? null }))

const safeLink = (url: string | null) => (url && /^https:\/\/(commons\.wikimedia\.org|world\.openfoodfacts\.org)\//.test(url) ? url : null)

export default function PhotoCreditsPage() {
  return (
    <main className="min-h-dvh bg-[#F7F7F7] px-4 py-10 text-[#171717] sm:px-6">
      <article className="mx-auto max-w-2xl rounded-[28px] bg-white p-6 sm:p-10">
        <Link href="/" aria-label="Back to DOORS"><BrandLogo tone="red" className="h-7" /></Link>
        <h1 className="mt-8 text-3xl font-extrabold tracking-tight">Photo credits</h1>
        <div className="mt-6 space-y-4 text-[15px] leading-relaxed text-[#404040]">
          <p>
            Some products on DOORS show a photo labelled <strong>&ldquo;Sample photo&rdquo;</strong>. These come from the shared DOORS
            product library. They show the kind of product, not the shop&apos;s own stock, so the item you receive may look different.
            Shops replace them with their own photos.
          </p>
          <p>The sample photos are used under Creative Commons Attribution-ShareAlike licences. Credits:</p>
        </div>
        <ul className="mt-6 divide-y divide-[#EEEEEE] text-[15px]">
          {credited.map((item) => {
            const link = safeLink(item.page)
            return (
              <li key={item.key} className="py-3">
                <p className="font-bold text-[#171717]">{item.title}</p>
                <p className="mt-0.5 text-[#525252]">{item.credit}</p>
                {link && <a href={link} target="_blank" rel="noopener noreferrer" className="mt-0.5 inline-block text-sm font-semibold text-[#171717] underline">Source</a>}
              </li>
            )
          })}
        </ul>
        <p className="mt-6 text-sm text-[#737373]">
          Licences: <a className="underline" href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>
          {" · "}<a className="underline" href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 3.0</a>
        </p>
        <Link href="/" className="mt-10 inline-flex min-h-12 items-center rounded-2xl bg-[#171717] px-5 text-sm font-bold text-white">Back to DOORS</Link>
      </article>
    </main>
  )
}
