"use client"

import { useChange } from "@/client/use-change"
import { type Choice, definitions, settingsContracts } from "../domain"

/** The choice in words, as in "Theme: Night". */
function inWords({ key, value }: Choice): string {
  const { title, control } = definitions[key]
  const chosen =
    control.kind === "switch"
      ? value === true
        ? "on"
        : "off"
      : control.options.find((option) => option.value === value)?.label
  return `${title}: ${chosen ?? ""}`
}

export const useSaveSetting = () =>
  useChange(settingsContracts.save, {
    update: (cached, { key, value }) => {
      cached.update(settingsContracts.get, {}, (now) => ({ ...now, [key]: value }))
    },
    message: (_, choice) => inWords(choice),
  })
