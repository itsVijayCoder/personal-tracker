"use client"

import * as z from "zod"
import { create } from "zustand"
import { initialLook, type Look, looks } from "@/shared/look"
import { groupings, signs } from "@/shared/money"
import { storedAs } from "./first-paint"

/** Something unreadable on the device costs that one choice, not the others. */
const preferences: z.ZodType<Look> = z.object({
  theme: z.enum(looks.theme).catch(initialLook.theme),
  sky: z.enum(looks.sky).catch(initialLook.sky),
  buttons: z.enum(looks.buttons).catch(initialLook.buttons),
  motion: z.enum(looks.motion).catch(initialLook.motion),
  sign: z.enum(signs).catch(initialLook.sign),
  grouping: z.enum(groupings).catch(initialLook.grouping),
  hidden: z.boolean().catch(initialLook.hidden),
})

/** What the device keeps, or the defaults if that cannot be read. */
export function readStored(): Look {
  try {
    return preferences.parse(JSON.parse(localStorage.getItem(storedAs) ?? "{}"))
  } catch {
    // Storage is refused, or holds something else.
    return preferences.parse({})
  }
}

/** How this device shows things. Starts as the page was built, so that React finds what it expects. */
export const usePreferences = create<Look>()(() => preferences.parse({}))
if (typeof window !== "undefined") usePreferences.setState(readStored())

export function setPreferences(change: Partial<Look>): void {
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

/**
 * Hides figures until the settings of the owner are here, who may have hidden them on another device.
 * The device does not keep it, as nobody chose it.
 */
export const hideUntilKnown = (): void => {
  usePreferences.setState({ hidden: true })
}

/** Follows what is stored for the owner. It may be a whole answer, of which only the look is kept. */
export const takeStored = (settings: Look): void => {
  setPreferences(preferences.parse(settings))
}
