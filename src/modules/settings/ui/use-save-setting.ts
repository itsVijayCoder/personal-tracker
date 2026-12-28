"use client"

import { useChange } from "@/client/use-change"
import { settingsContracts } from "../domain"
import { inWords } from "./in-words"

export const useSaveSetting = () =>
  useChange(settingsContracts.save, {
    update: (cached, { key, value }) => {
      cached.update(settingsContracts.get, {}, (now) => ({ ...now, [key]: value }))
    },
    message: (_, choice) => inWords(choice),
  })
