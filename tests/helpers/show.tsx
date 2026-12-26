import type { ReactNode } from "react"
import { flushSync } from "react-dom"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, expect } from "vitest"
import { cdp } from "vitest/browser"
import "../../src/app/globals.css"

// The app brings this font itself. Without it a test would measure whatever the computer has.
const fontFile = new URL("../../src/app/fonts/hanken-grotesk.woff2", import.meta.url)
const hanken = new FontFace("hanken", `url(${fontFile.href})`, { weight: "100 900" })
document.fonts.add(await hanken.load())
document.documentElement.style.setProperty("--font-hanken", "hanken")

// Files share the storage of one browser. Without this, a file that hid amounts hides them in the next.
localStorage.clear()

/** What React and the browser complain about. A test with a complaint fails, as in a story. */
const problems: string[] = []
const { error } = console
console.error = (...about: unknown[]) => {
  problems.push(about.join(" "))
  error(...about)
}

let shown: { root: Root; place: HTMLElement } | undefined

/** Draws something on the empty page of a component test, or draws it again with other values. */
export function show(node: ReactNode): void {
  if (shown === undefined) {
    const place = document.body.appendChild(document.createElement("div"))
    place.style.padding = "24px"
    shown = { root: createRoot(place), place }
  }
  const { root } = shown
  // On the page before the next line of the test, so that no test looks at the drawing before.
  flushSync(() => {
    root.render(node)
  })
}

/** The first part of an element that fits a selector. A test that finds none fails here. */
export function within(element: Element, selector: string): HTMLElement {
  const found = element.querySelector<HTMLElement>(selector)
  if (found === null) throw new Error(`nothing fits ${selector} in ${element.outerHTML}`)
  return found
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
  expect(problems.splice(0)).toEqual([])
})
