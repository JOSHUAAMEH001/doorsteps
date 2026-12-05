import type { MetadataRoute } from "next"

/**
 * Links to www.doorsteps.com.ng should open in the browser; the installed app opens from its
 * home-screen icon. `handle_links: "not-preferred"` asks the browser not to capture website
 * links into the installed app. It is a hint from the proposed Web App Manifest "handle_links"
 * member: browsers that don't support it ignore it (Next's manifest type doesn't list it yet,
 * hence the separate object). Android also lets the person switch this off per app
 * (Settings → Apps → DOORS → Open by default), and desktop Chrome in the app's settings.
 */
const linkHandling = { handle_links: "not-preferred" } as const

/** Web app manifest: makes DOORS installable to the home screen (served at /manifest.webmanifest). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    ...linkHandling,
    id: "/",
    name: "DOORS: Food & groceries delivered",
    short_name: "DOORS",
    description: "Food and groceries from local vendors around ESUT and Agbani, delivered to your door.",
    start_url: "/?source=pwa",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#D71920",
    theme_color: "#D71920",
    categories: ["food", "shopping", "lifestyle"],
    icons: [
      { src: "/pwa/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  }
}
