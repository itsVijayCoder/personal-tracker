"use client"

import { useInfiniteQuery } from "@tanstack/react-query"
import type * as z from "zod"
import { call } from "@/client/api"
import { queryKeys } from "@/client/query-keys"
import { moneyContracts } from "../domain"

const contract = moneyContracts.entries
type Asked = Omit<z.input<typeof contract.input>, "after">

/**
 * The entries that a filter and a search leave, as far down as somebody went. Those that are not
 * wanted yet are not asked for, and given out if they are there.
 */
export function useEntries(asked: Asked, isWanted = true) {
  const { data, error, refetch, fetchNextPage, isFetchNextPageError, isFetchingNextPage } =
    useInfiniteQuery({
      enabled: isWanted,
      queryKey: queryKeys.answer(contract, asked),
      queryFn: ({ pageParam }) =>
        call(contract, { ...asked, ...(pageParam !== null && { after: pageParam }) }),
      initialPageParam: null as string | null,
      getNextPageParam: ({ next }) => next,
    })
  // As in `useAnswer`: what could not be read again may be wrong by now.
  if (error !== null && !isFetchNextPageError)
    return { is: "failed", why: error.message, retry: () => void refetch() } as const
  const [first] = data?.pages ?? []
  if (data === undefined || first === undefined) return { is: "loading" } as const
  return {
    is: "there",
    today: first.today,
    found: first.found,
    entries: data.pages.flatMap(({ entries }) => entries),
    isToTheEnd: data.pages.at(-1)?.next === null,
    older: {
      /** Why the last try to read them failed. */
      why: isFetchNextPageError ? error.message : null,
      isLoading: isFetchingNextPage,
      load: () => void fetchNextPage(),
    },
  } as const
}
