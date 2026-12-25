import type { ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach } from "vitest"
import { cdp } from "vitest/browser"
import "../../src/app/globals.css"

let shown: { root: Root; place: HTMLElement } | undefined

/** Draws something on the empty page of a component test, or draws it again with other values. */
export function show(node: ReactNode): void {
  if (shown === undefined) {
    const place = document.body.appendChild(document.createElement("div"))
    place.style.padding = "24px"
    shown = { root: createRoot(place), place }
  }
  shown.root.render(node)
}

/** Pretends that the device asks for something, such as `prefers-reduced-motion: reduce`. */
export const device = async (settings: Record<string, string>) => {
  const features = Object.entries(settings).map(([name, value]) => ({ name, value }))
  await cdp().send("Emulation.setEmulatedMedia", { features })
}

afterEach(async () => {
  shown?.root.unmount()
  shown?.place.remove()
  shown = undefined
  await device({})
})
