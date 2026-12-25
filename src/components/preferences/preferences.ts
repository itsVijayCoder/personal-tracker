"use client"

import * as z from "zod"
import { create } from "zustand"
import type { AmountStyle } from "@/shared/money"
import { looks, storedAs } from "./looks"

const signs = ["₹", "Rs", "$", "€", ""] as const satisfies readonly AmountStyle["sign"][]
const groupings = ["indian", "western"] as const satisfies readonly AmountStyle["grouping"][]

/** Something unreadable on the device costs that one choice, not the others. */
const preferences = z.object({
  theme: z.enum(looks.theme).catch("auto"),
  sky: z.enum(looks.sky).catch("blue"),
  buttons: z.enum(looks.buttons).catch("ink"),
  motion: z.enum(looks.motion).catch("full"),
  sign: z.enum(signs).catch("₹"),
  grouping: z.enum(groupings).catch("indian"),
  hidden: z.boolean().catch(false),
})
export type Preferences = z.infer<typeof preferences>

/** What the device keeps, or the defaults if that cannot be read. */
export function readStored(): Preferences {
  try {
    return preferences.parse(JSON.parse(localStorage.getItem(storedAs) ?? "{}"))
  } catch {
    // Storage is refused, or holds something else.
    return preferences.parse({})
  }
}

/** How this device shows things. Starts as the page was built, so that React finds what it expects. */
export const usePreferences = create<Preferences>()(() => preferences.parse({}))
if (typeof window !== "undefined") usePreferences.setState(readStored())

export function setPreferences(change: Partial<Preferences>): void {
  usePreferences.setState(change)
  const now = usePreferences.getState()
  const { theme, sky, buttons, motion } = now
  Object.assign(document.documentElement.dataset, { theme, sky, buttons, motion })
  try {
    localStorage.setItem(storedAs, JSON.stringify(now))
  } catch {
    // Storage is refused or full. The choice holds until the page is closed.
  }
}
