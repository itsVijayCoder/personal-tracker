import { useSyncExternalStore } from "react"
import { useInstallNews } from "@/client/stores/install"
import { type InstallState, installState } from "./install-state"

declare global {
  interface Navigator {
    /** Only on an iPhone and an iPad: opened from the Home Screen. */
    readonly standalone?: boolean
    /** Only in browsers built on Chromium. */
    readonly userAgentData?: { readonly brands: readonly { readonly brand: string }[] }
  }
}

// Firefox shows the address in the window of an app, and calls that minimal.
const ownWindow = "(display-mode: standalone), (display-mode: minimal-ui)"

/** Chromium can move an open tab into the window of the app, so it is not asked just once. */
const followWindow = (tell: () => void) => {
  const media = matchMedia(ownWindow)
  media.addEventListener("change", tell)
  return () => {
    media.removeEventListener("change", tell)
  }
}

/** Null until the browser can be asked, which is before anything is drawn. */
export function useInstallState(): InstallState | null {
  const { heard } = useInstallNews()
  const isOwnWindow = useSyncExternalStore(
    followWindow,
    () => navigator.standalone === true || matchMedia(ownWindow).matches,
    () => null,
  )
  if (isOwnWindow === null) return null
  return installState({
    agent: navigator.userAgent,
    fingers: navigator.maxTouchPoints,
    brands: navigator.userAgentData?.brands.map(({ brand }) => brand) ?? [],
    ownWindow: isOwnWindow,
    heard,
  })
}
