"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useRef, useState } from "react"
import { ApiError, wasRefused } from "@/client/api"
import { askState } from "./gate"
import { PasskeyError, reasonOf } from "./passkeys"

/**
 * One thing at a time that somebody does before the app is open, and why it did not work. After it
 * the server is asked again, also when nobody knows whether it was stored.
 */
export function useDoor() {
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const newest = useRef(0)

  /** `quietly` says nothing when somebody or the browser did not want it now. */
  const run = async (task: () => Promise<void>, { quietly = false } = {}): Promise<void> => {
    const mine = ++newest.current
    setBusy(true)
    setProblem(undefined)
    try {
      await task()
      await askState(client)
    } catch (error) {
      if (mine !== newest.current) return
      const unwanted = error instanceof PasskeyError && error.why === "cancelled"
      if (!(quietly && unwanted)) setProblem(reasonOf(error))
      const closed =
        error instanceof ApiError && (error.code === "signed_out" || error.code === "locked")
      if (closed || !(error instanceof PasskeyError || wasRefused(error))) await askState(client)
    }
    if (mine === newest.current) setBusy(false)
  }
  return { busy, problem, run }
}
