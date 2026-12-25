"use client"

import { useAnswer } from "@/client/use-answer"
import { settingsContracts } from "../domain"

export const useSettings = () => useAnswer(settingsContracts.get, {})
