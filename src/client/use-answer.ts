"use client"

import { useQuery } from "@tanstack/react-query"
import type * as z from "zod"
import type { Contract } from "@/shared/contract"
import { call } from "./api"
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
