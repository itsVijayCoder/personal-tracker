import type { MetadataRoute } from "next"
import { ground } from "./ground"

export const dynamic = "force-static"

/** How a phone keeps the app on its Home Screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Personal tracker",
    short_name: "Tracker",
    start_url: "/",
    display: "standalone",
    background_color: ground.day,
    theme_color: ground.day,
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  }
}
