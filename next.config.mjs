/** @type {import('next').NextConfig} */
const supabaseUrl = process.env.APP_SUPABASE_URL ?? process.env.NEXT_PUBLIC_APP_SUPABASE_URL
const supabaseOrigin = supabaseUrl ? new URL(supabaseUrl) : null

const nextConfig = {
  poweredByHeader: false,
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    remotePatterns: supabaseOrigin
      ? [{
          protocol: supabaseOrigin.protocol.replace(":", ""),
          hostname: supabaseOrigin.hostname,
          pathname: "/**",
        }]
      : [],
  },
  // Short links for recruitment. Temporary (307) so they can change after launch.
  // The #fragment opens the matching form on /join (landing-page.tsx reads location.hash).
  async redirects() {
    return [
      { source: "/rider", destination: "/join#apply-rider", permanent: false },
      { source: "/vendor", destination: "/join#apply-vendor", permanent: false },
    ]
  },
  // The service worker must always be re-checked so updates reach installed phones quickly.
  async headers() {
    return [
      {
        // Baseline browser protections for every page. A strict Content-Security-Policy is
        // deliberately not set here: it needs a nonce set-up so Next's inline scripts keep working.
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "geolocation=(self), camera=(self), microphone=(), payment=(), usb=(), interest-cohort=()" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
        ],
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ]
  },
}

export default nextConfig
