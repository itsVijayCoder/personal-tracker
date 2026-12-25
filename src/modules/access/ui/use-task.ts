"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { lockIfTold } from "@/client/changes"
import { reasonOf } from "./passkeys"

/** One thing at a time that somebody does in the open app, and why it did not work. */
export function useTask() {
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()

  const run = async (task: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setProblem(undefined)
    try {
      await task()
    } catch (error) {
      if (!lockIfTold(client, error)) setProblem(reasonOf(error))
    }
    setBusy(false)
  }
  return { busy, problem, setProblem, run }
}
