"use client"

import type * as z from "zod"
import { useChange } from "@/client/use-change"
import type { Contract } from "@/shared/contract"
import { moneyContracts, type MoneyLists } from "../domain"
import {
  inNewOrder,
  withAccount,
  withAccountAgain,
  withBudgets,
  withCategory,
  withCategoryAgain,
  withoutAccount,
  withoutCategory,
  withoutType,
  withPerson,
  withType,
} from "./previews"

const added = ({ version, name }: { version: number; name: string }, saved: string) =>
  version === 0 ? `${name} added` : saved

/** A change to the lists: how they look after it, and what is said when it is stored. */
export function useListChange<I extends z.ZodType, O extends { changeId: string | null }>(
  contract: Contract<I, O>,
  preview: (lists: MoneyLists, input: z.input<I>) => MoneyLists,
  message: (result: O, input: z.input<I>) => string,
) {
  return useChange(contract, {
    update: (cached, input) => {
      cached.update(moneyContracts.lists, {}, (lists) => preview(lists, input))
    },
    message,
  }).mutate
}

export const useReorder = () =>
  useListChange(moneyContracts.reorder, inNewOrder, () => "New order saved")

export const useSaveAccount = () =>
  useListChange(moneyContracts.saveAccount, withAccount, (_, input) =>
    added(input, "Account saved"),
  )
export const useCloseAccount = (name: string) =>
  useListChange(moneyContracts.closeAccount, withoutAccount, ({ deleted }) =>
    deleted ? `${name} deleted` : `${name} closed. Its entries are kept`,
  )
export const useReopenAccount = () =>
  useListChange(moneyContracts.reopenAccount, withAccountAgain, () => "Account shown again")

export const useSavePerson = () =>
  useListChange(moneyContracts.savePerson, withPerson, (_, { name }) => `${name} added`)

export const useSaveType = () =>
  useListChange(moneyContracts.saveType, withType, (_, input) => added(input, "Type saved"))
export const useRemoveType = () =>
  useListChange(moneyContracts.removeType, withoutType, () => "Type deleted")

export const useSaveCategory = () =>
  useListChange(moneyContracts.saveCategory, withCategory, (_, input) =>
    added(input, "Category saved"),
  )
export const useSaveBudget = () =>
  useListChange(moneyContracts.saveBudget, withBudgets, (_, { month, categories }) =>
    categories.length > 0
      ? "Budgets saved"
      : month?.now === null
        ? "Budget removed"
        : "Budget saved",
  )
export const useRemoveCategory = () =>
  useListChange(moneyContracts.removeCategory, withoutCategory, ({ deleted }) =>
    deleted ? "Category deleted" : "Category hidden. Its entries are kept",
  )
export const useShowCategory = () =>
  useListChange(moneyContracts.showCategory, withCategoryAgain, () => "Category shown again")
