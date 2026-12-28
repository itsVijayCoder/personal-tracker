"use client"

import { useChange } from "@/client/use-change"
import { setPreferences } from "@/components/preferences/preferences"
import { settingsContracts } from "../domain"
import { inWords } from "./in-words"

/**
 * Hides or shows every figure, from anywhere in the app. The device does it at once and keeps it,
 * also if it cannot be stored: somebody may be looking. A failed save says so, and can be tried again.
 */
export function useHideAmounts(): (hidden: boolean) => void {
  const { mutate } = useChange(settingsContracts.save, {
    // Nothing to show early in the settings, but an older answer on its way is not waited for.
    update: (cached) => {
      cached.update(settingsContracts.get, {}, (now) => now)
    },
    message: (_, choice) => inWords(choice),
  })
  return (hidden) => {
    setPreferences({ hidden })
    mutate({ key: "hidden", value: hidden })
  }
}
