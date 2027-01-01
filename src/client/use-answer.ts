"use client"

import { notifyManager, type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState, useSyncExternalStore } from "react"
import type * as z from "zod"
import type { Contract } from "@/shared/contract"
import { todayIn } from "@/shared/date"
import { call } from "./api"
import { isWaiting } from "./changes"
import { now, zoneHere } from "./clock"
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
 * Something that changes without an answer coming in. The cache tells of everything around it: that
 * a change was made, that the day has turned or that somebody came back.
 */
function useCache(look: (client: QueryClient) => boolean): boolean {
  const client = useQueryClient()
  return useSyncExternalStore(
    (tell) => client.getQueryCache().subscribe(notifyManager.batchCalls(tell)),
    () => look(client),
    () => false,
  )
}

/**
 * For a figure that is only right on its day. An answer from before midnight is not given out any
 * more, also when the phone slept until the morning. The days are those of the clock of this device
 * alone, so it does not matter whether that is right.
 */
export function useAnswerOfToday<I extends z.ZodType, O>(
  contract: Contract<I, O>,
  input: z.input<I>,
): Answer<O> {
  const answer = useAnswer(contract, input)
  const isOld = useCache((client) => {
    const at = client.getQueryState(queryKeys.answer(contract, input))?.dataUpdatedAt ?? 0
    return todayIn(at, zoneHere()) !== todayIn(now(), zoneHere())
  })
  return answer.is === "there" && isOld ? { is: "loading" } : answer
}

/**
 * Whether an answer may be out of date, as a change is on its way or it is being read again. Such a
 * figure can be looked at for that moment, and is not put into something that is stored.
 */
export function useMayChange<I extends z.ZodType, O>(
  contract: Contract<I, O>,
  input: z.input<I>,
): boolean {
  return useCache(
    (client) =>
      isWaiting(client) ||
      client.getQueryState(queryKeys.answer(contract, input))?.fetchStatus === "fetching",
  )
}

/**
 * An answer for a form that is open. When it cannot be read again, this keeps the last one, so that
 * nothing that was typed is lost. The server checks what is sent in any case. Nothing is kept for a
 * form that is closed: the next one would begin with what is old.
 */
export function useKept<T extends object>(answer: Answer<T>, isOpen = true): T | undefined {
  const [last, setLast] = useState<T>()
  // Locking the app empties the answer, and then it is not kept here either.
  const kept = answer.is === "failed" && isOpen ? last : undefined
  const now = answer.is === "there" ? answer.data : kept
  if (now !== last) setLast(now)
  return now
}
