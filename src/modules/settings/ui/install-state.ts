import type { InstallNews } from "@/client/stores/install"
import { readBrowser } from "@/shared/browser"

export interface SeenHere {
  agent: string
  /** How many fingers the screen feels at once. */
  fingers: number
  /** The names a browser built on Chromium gives itself. The others give none. */
  brands: readonly string[]
  /** Opened from its own icon and not in a tab. */
  ownWindow: boolean
  /** What the browser has said about it since the page was loaded. */
  heard: InstallNews["heard"]
}

export type InstallState =
  | "running"
  | Exclude<InstallNews["heard"], "nothing">
  | "home-screen"
  | "dock"
  | "menu-of-chrome"
  | "menu-of-firefox-on-android"
  | "address-bar-of-firefox"
  | "not-offered"
  | "cannot"

const version = (firefox: string) => Number(/Firefox\/(\d+)/.exec(firefox)?.[1] ?? 0)

/** Where installing the app stands, as far as this device and this browser let anybody know. */
export function installState({ agent, fingers, brands, ownWindow, heard }: SeenHere): InstallState {
  if (ownWindow) return "running"
  if (heard !== "nothing") return heard

  const { browser, system } = readBrowser(agent, fingers)
  // A page inside another app says less about itself than a browser, and nothing can be installed there.
  const isInsideAnApp =
    browser === null ||
    (browser === "Safari" && !agent.includes("Version/")) ||
    agent.includes("; wv)")
  if (isInsideAnApp) return "cannot"
  if (system === "iPhone" || system === "iPad") return "home-screen"
  switch (browser) {
    case "Safari":
      return system === "Mac" ? "dock" : "cannot"
    case "Firefox":
      if (system === "Android") return "menu-of-firefox-on-android"
      return system === "Windows" && version(agent) >= 143 ? "address-bar-of-firefox" : "cannot"
    case "Chrome":
    case "Edge":
      return brands.includes("Google Chrome") ? "menu-of-chrome" : "not-offered"
  }
}
