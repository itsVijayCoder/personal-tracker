import * as z from "zod"
import { contract } from "@/shared/contract"
import { id } from "@/shared/id"
import type { Paise } from "@/shared/money"
import { saveAccountInput } from "./account-input"
import { billInput, payBillInput, reopenBillInput, statementInput } from "./bill-input"
import { budgetInput } from "./budget"
import { categoryInput } from "./category-input"
import { checkInput } from "./check-input"
import type { SeenEntry } from "./entry"
import { type EntriesPage, entriesInput } from "./entry-page"
import type { MoneyLists } from "./lists"
import {
  type AccountView,
  categoryAsked,
  type CategoryView,
  historyInput,
  type MoneyHistory,
  monthInput,
  type MonthView,
} from "./months"
import type { DateKey } from "@/shared/date"
import type { OftenBought } from "./often-bought"
import { billAnswer, saveEntryInput } from "./entry-input"
import { asksGoals, correctGoalsInput, goalInput } from "./goal-input"
import { endLoanPaymentInput, moveToLoanInput, saveLoanPlanInput } from "./loan-input"
import { personInput, settlePersonInput } from "./person-input"
import { reorderInput } from "./reorder-input"
import { typeInput } from "./type-input"

/** A row as the screen that asks has seen it. */
const seen = z.strictObject({ id, version: z.int().min(1) })
interface Saved {
  changeId: string | null
}

/** What an entry did when it was stored or removed. */
export interface EntrySaved extends Saved {
  /** What the accounts that it touched hold now. */
  balances: readonly { accountId: string; balance: Paise }[]
  /** The closed accounts that are open again, by name, as they are no longer at zero. */
  reopened: readonly string[]
  /** The goals that hold nothing now, by name, as more was taken out of them than they held. */
  emptied: readonly string[]
}

/** Something that was bought in the last days of a bill, so it can be on the next one. */
export interface LateCharge {
  id: string
  date: DateKey
  title: string
  amount: Paise
}

export interface EntryFound {
  entry: SeenEntry | null
  /** The date of its item that it paid. Null when it paid none. */
  due: DateKey | null
}

export const moneyContracts = {
  lists: contract<MoneyLists>()({
    method: "GET",
    path: "/api/money/lists",
    access: "unlocked",
    input: z.object({}),
  }),
  oftenBought: contract<{ bought: readonly OftenBought[] }>()({
    method: "GET",
    path: "/api/money/often-bought",
    access: "unlocked",
    input: z.object({}),
  }),
  saveAccount: contract<Saved>()({
    method: "POST",
    path: "/api/money/save-account",
    access: "unlocked",
    input: saveAccountInput,
  }),
  closeAccount: contract<Saved & { deleted: boolean }>()({
    method: "POST",
    path: "/api/money/close-account",
    access: "unlocked",
    // The account that takes over what this one was usually chosen for.
    input: seen.extend({ insteadId: id.nullable(), ...asksGoals }),
  }),
  reopenAccount: contract<Saved>()({
    method: "POST",
    path: "/api/money/reopen-account",
    access: "unlocked",
    input: seen,
  }),
  reorder: contract<Saved>()({
    method: "POST",
    path: "/api/money/reorder",
    access: "unlocked",
    input: reorderInput,
  }),
  saveCategory: contract<Saved & { moved: number }>()({
    method: "POST",
    path: "/api/money/save-category",
    access: "unlocked",
    input: categoryInput,
  }),
  removeCategory: contract<Saved & { deleted: boolean }>()({
    method: "POST",
    path: "/api/money/remove-category",
    access: "unlocked",
    input: seen,
  }),
  showCategory: contract<Saved>()({
    method: "POST",
    path: "/api/money/show-category",
    access: "unlocked",
    input: seen,
  }),
  /** The budget of the month and those of any categories, at once. */
  saveBudget: contract<Saved>()({
    method: "POST",
    path: "/api/money/save-budget",
    access: "unlocked",
    input: budgetInput,
  }),
  saveGoal: contract<Saved>()({
    method: "POST",
    path: "/api/money/save-goal",
    access: "unlocked",
    input: goalInput,
  }),
  /** Ends a goal, or deletes one that nothing was ever put into. */
  /** `freed` is how much is in no goal because of it. */
  endGoal: contract<Saved & { deleted: boolean; freed: Paise }>()({
    method: "POST",
    path: "/api/money/end-goal",
    access: "unlocked",
    input: seen,
  }),
  reopenGoal: contract<Saved & Pick<EntrySaved, "emptied">>()({
    method: "POST",
    path: "/api/money/reopen-goal",
    access: "unlocked",
    input: seen.extend(asksGoals),
  }),
  /** What goals hold of the money that is set aside, and how much too much that still is. */
  correctGoals: contract<Saved & { over: Paise }>()({
    method: "POST",
    path: "/api/money/correct-goals",
    access: "unlocked",
    input: correctGoalsInput,
  }),
  saveType: contract<Saved>()({
    method: "POST",
    path: "/api/money/save-type",
    access: "unlocked",
    input: typeInput,
  }),
  savePerson: contract<Saved>()({
    method: "POST",
    path: "/api/money/save-person",
    access: "unlocked",
    input: personInput,
  }),
  /** "Call it even": nothing is open with a person any more. */
  settlePerson: contract<EntrySaved>()({
    method: "POST",
    path: "/api/money/settle-person",
    access: "unlocked",
    input: settlePersonInput,
  }),
  /** "Make this my plan": something extra each month for the loan that comes first. */
  saveLoanPlan: contract<EntrySaved>()({
    method: "POST",
    path: "/api/money/save-loan-plan",
    access: "unlocked",
    input: saveLoanPlanInput,
  }),
  /** "Move to a loan": a card owes less, and a loan owes more. */
  moveToLoan: contract<EntrySaved>()({
    method: "POST",
    path: "/api/money/move-to-loan",
    access: "unlocked",
    input: moveToLoanInput,
  }),
  /** The payment of a loan that is paid off, to the next one or nowhere. */
  endLoanPayment: contract<EntrySaved>()({
    method: "POST",
    path: "/api/money/end-loan-payment",
    access: "unlocked",
    input: endLoanPaymentInput,
  }),
  /** The entries a few at a time, the latest first. */
  entries: contract<EntriesPage>()({
    method: "GET",
    path: "/api/money/entries",
    access: "unlocked",
    input: entriesInput,
  }),
  month: contract<MonthView>()({
    method: "GET",
    path: "/api/money/month",
    access: "unlocked",
    input: monthInput,
  }),
  history: contract<MoneyHistory>()({
    method: "GET",
    path: "/api/money/history",
    access: "unlocked",
    input: historyInput,
  }),
  account: contract<AccountView>()({
    method: "GET",
    path: "/api/money/account",
    access: "unlocked",
    input: z.object({ id }),
  }),
  category: contract<CategoryView>()({
    method: "GET",
    path: "/api/money/category",
    access: "unlocked",
    input: categoryAsked,
  }),
  /** One entry as it is stored now, or null when it is not there. */
  entry: contract<EntryFound>()({
    method: "GET",
    path: "/api/money/entry",
    access: "unlocked",
    input: z.object({ id }),
  }),
  /** `forGoal` is what it put into its goal as it was stored, below zero when it took from it. */
  saveEntry: contract<EntrySaved & { forGoal: Paise }>()({
    method: "POST",
    path: "/api/money/save-entry",
    access: "unlocked",
    input: saveEntryInput,
  }),
  removeEntry: contract<EntrySaved>()({
    method: "POST",
    path: "/api/money/remove-entry",
    access: "unlocked",
    // Asked when it paid a bill.
    input: seen.extend({ bill: billAnswer.optional(), ...asksGoals }),
  }),
  /** "Adjust": the real figure of an account, with what was said about the rows beside it. */
  checkBalance: contract<EntrySaved>()({
    method: "POST",
    path: "/api/money/check-balance",
    access: "unlocked",
    input: checkInput,
  }),
  payBill: contract<EntrySaved>()({
    method: "POST",
    path: "/api/money/pay-bill",
    access: "unlocked",
    input: payBillInput,
  }),
  reopenBill: contract<EntrySaved>()({
    method: "POST",
    path: "/api/money/reopen-bill",
    access: "unlocked",
    input: reopenBillInput,
  }),
  /** What to ask about when the real statement is lower: "On this bill?" */
  lateCharges: contract<{ charges: readonly LateCharge[] }>()({
    method: "GET",
    path: "/api/money/late-charges",
    access: "unlocked",
    input: billInput,
  }),
  confirmStatement: contract<EntrySaved>()({
    method: "POST",
    path: "/api/money/confirm-statement",
    access: "unlocked",
    input: statementInput,
  }),
  removeType: contract<Saved>()({
    method: "POST",
    path: "/api/money/remove-type",
    access: "unlocked",
    input: seen,
  }),
}
