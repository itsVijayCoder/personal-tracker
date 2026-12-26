"use client"

import { useState } from "react"
import { useAnswer } from "@/client/use-answer"
import { moneyContracts, type MoneyLists } from "../domain"

/** Accounts, types, categories and people, in one request that every screen shares. */
export const useLists = () => useAnswer(moneyContracts.lists, {})

/**
 * The lists for a form that is open. When they cannot be read again, it keeps the last ones, so that
 * nothing that was typed is lost. The server checks what is sent in any case.
 */
export function useListsOfForm(): MoneyLists | undefined {
  const lists = useLists()
  const [last, setLast] = useState<MoneyLists>()
  // Locking the app empties the answer, and then it is not kept here either.
  const now = lists.is === "there" ? lists.data : lists.is === "failed" ? last : undefined
  if (now !== last) setLast(now)
  return now
}
