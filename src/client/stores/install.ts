import { create } from "zustand"

/** Only browsers built on Chromium send it, so TypeScript does not know it. */
interface InstallOffer extends Event {
  prompt: () => Promise<{ outcome: "accepted" | "dismissed" }>
}
declare global {
  interface WindowEventMap {
    beforeinstallprompt: InstallOffer
  }
}

/** What the browser has said about installing the app since the page was loaded. */
export type InstallNews =
  | { heard: "nothing" | "asking" | "refused" | "installed" }
  | { heard: "offered"; offer: InstallOffer }

export const useInstallNews = create<InstallNews>()(() => ({ heard: "nothing" }))

const hear = (news: InstallNews) => {
  useInstallNews.setState(news, true)
}

/** Keeps the offer, which comes once and early, until somebody opens Settings. */
export function followInstall(): void {
  window.addEventListener("beforeinstallprompt", (offer) => {
    // Settings shows it instead of a bar over the page.
    offer.preventDefault()
    hear({ heard: "offered", offer })
  })
  window.addEventListener("appinstalled", () => {
    hear({ heard: "installed" })
  })
}

/** Opens the browser's own question. An offer counts once, whatever the answer. */
export async function install(): Promise<void> {
  const news = useInstallNews.getState()
  if (news.heard !== "offered") return
  hear({ heard: "asking" })
  const heard = await news.offer.prompt().then(
    ({ outcome }) => (outcome === "accepted" ? "installed" : "refused"),
    // The browser did not ask after all.
    () => "nothing" as const,
  )
  // After a No, the next offer can be here before the answer is.
  if (useInstallNews.getState().heard === "asking") hear({ heard })
}
