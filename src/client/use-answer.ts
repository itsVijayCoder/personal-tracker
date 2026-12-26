"use client"

import { notifyManager, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState, useSyncExternalStore } from "react"
import type * as z from "zod"
import type { Contract } from "@/shared/contract"
import { call } from "./api"
import { isWaiting } from "./changes"
import { queryKeys } from "./query-keys"

export type Answer<O> =
  { is: "loading" } | { is: "failed"; why: string; retry: () => void } | { is: "there"; data: O }

/**
 * Reads a route. When it could not be read again, the older answer is not given out: it may be wrong
 * by now, and nothing on the screen would say so.
 */
export function useAnswer<I extends z.ZodType, O>(
  contract: Contract<I, O>,
  input: z.input<I>,
): Answer<O> {
  const { data, error, refetch } = useQuery({
    queryKey: queryKeys.answer(contract, input),
    queryFn: () => call(contract, input),
  })
  if (error !== null) return { is: "failed", why: error.message, retry: () => void refetch() }
  return data === undefined ? { is: "loading" } : { is: "there", data }
}

/**
 * Whether an answer may be out of date, as a change is on its way or it is being read again. Such a
 * figure can be looked at for that moment, and is not put into something that is stored.
 */
export function useMayChange<I extends z.ZodType, O>(
  contract: Contract<I, O>,
  input: z.input<I>,
): boolean {
  const client = useQueryClient()
  return useSyncExternalStore(
    (tell) => client.getQueryCache().subscribe(notifyManager.batchCalls(tell)),
    () =>
      isWaiting(client) ||
      client.getQueryState(queryKeys.answer(contract, input))?.fetchStatus === "fetching",
    () => false,
  )
}

/**
 * An answer for a form that is open. When it cannot be read again, this keeps the last one, so that
 * nothing that was typed is lost. The server checks what is sent in any case.
 */
export function useKept<T extends object>(answer: Answer<T>): T | undefined {
  const [last, setLast] = useState<T>()
  // Locking the app empties the answer, and then it is not kept here either.
  const now = answer.is === "there" ? answer.data : answer.is === "failed" ? last : undefined
  if (now !== last) setLast(now)
  return now
}
