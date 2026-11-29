import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"

/**
 * Where to send the user after the callback. Only paths on this site are allowed, so the link
 * can't be used to bounce people to another website (open redirect). Anything else goes to "/".
 * - must start with exactly one "/" (not "//", which browsers treat as another host)
 * - no "\" anywhere (browsers treat "/\evil.com" like "//evil.com")
 * - no control characters (the URL parser silently removes tabs/newlines, e.g. "/\t/evil.com")
 * - and, after parsing, it must still be on this site's origin
 */
function safeNextPath(requested: string | null, origin: string): string {
  if (!requested) return "/"
  if (!requested.startsWith("/") || requested.startsWith("//")) return "/"
  if (requested.includes("\\") || /[\u0000-\u001f\u007f]/.test(requested)) return "/"
  try {
    const target = new URL(requested, origin)
    if (target.origin !== origin) return "/"
    return `${target.pathname}${target.search}${target.hash}`
  } catch {
    return "/"
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const code = url.searchParams.get("code")
  const next = safeNextPath(url.searchParams.get("next"), url.origin)

  if (code) {
    try {
      const supabase = await createClient()
      const { error } = await supabase.auth.exchangeCodeForSession(code)
      if (error) {
        console.error("[auth/callback] code exchange failed", error.code ?? error.message)
        return NextResponse.redirect(new URL("/?auth=login", url.origin))
      }
    } catch (error) {
      console.error("[auth/callback] code exchange threw", error)
      return NextResponse.redirect(new URL("/?auth=login", url.origin))
    }
  }

  return NextResponse.redirect(new URL(next, url.origin))
}
