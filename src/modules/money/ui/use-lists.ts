"use client"

import { useAnswer, useKept } from "@/client/use-answer"
import { moneyContracts, type MoneyLists } from "../domain"

/** Accounts, types, categories and people, in one request that every screen shares. */
export const useLists = () => useAnswer(moneyContracts.lists, {})

/** The lists for a form that is open. */
export const useListsOfForm = (): MoneyLists | undefined => useKept(useLists())
