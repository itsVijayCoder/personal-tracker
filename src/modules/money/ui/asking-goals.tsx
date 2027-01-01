"use client"

import { useEffect, useId } from "react"
import { hostGoals, useAskedGoals } from "@/client/stores/asked-goals"
import { AskedGoals } from "./later"

/**
 * Where "Which goal did it come from?" is asked. One stands in the frame of the app, and one in each
 * sheet that stays open until its change is stored, as the question has to stand on top of it.
 */
export function AskingGoals({ isOpen = true }: { isOpen?: boolean }) {
  const id = useId()
  useEffect(() => (isOpen ? hostGoals(id) : undefined), [id, isOpen])
  const isHere = useAskedGoals(({ hosts }) => hosts.at(-1) === id)
  const isAsked = useAskedGoals(({ question }) => question !== null)
  return isAsked && <AskedGoals isHere={isHere} />
}
