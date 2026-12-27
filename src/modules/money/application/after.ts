import { type AccountState, accountsAfter } from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
import type { DateKey } from "@/shared/date"
import { invariant } from "@/shared/invariant"
import type { Paise } from "@/shared/money"
import {
  type CardAccount,
  type CardBill,
  openBills,
  type StoredEntry,
  withEntryOnBill,
} from "../domain"
import { billsIn } from "./facts"
import { accountStates, entryOf } from "./listed"
import type { MoneyRows, StoredLists } from "./ports"

/** An entry before and after a change. Null where there is none. */
export interface EntryStep {
  before: StoredEntry | null
  after: StoredEntry | null
}

/** What is stored for it. */
export function entryChange({ before, after }: EntryStep): Change<MoneyRows> {
  if (before === null) {
    invariant(after !== null, "a change of an entry that is nowhere")
    return { op: "insert", table: "transactions", row: after }
  }
  return after === null
    ? { op: "delete", table: "transactions", before }
    : { op: "update", table: "transactions", before, after }
}

/** The accounts once some entries are changed. */
export const statesAfter = (
  states: readonly AccountState[],
  steps: readonly EntryStep[],
  today: DateKey,
): readonly AccountState[] =>
  steps.reduce(
    (accounts, { before, after }) =>
      accountsAfter(
        accounts,
        {
          ...(before !== null && { before: entryOf(before) }),
          ...(after !== null && { after: entryOf(after) }),
        },
        today,
      ),
    states,
  )

export interface CardAfter extends AccountState {
  account: CardAccount
  /** Oldest first, each with what is left on it. */
  bills: readonly (CardBill & { left: Paise })[]
}

/** The cards with their bills once some entries are changed. */
export function cardsAfter(
  stored: StoredLists,
  steps: readonly EntryStep[],
  today: DateKey,
): readonly CardAfter[] {
  const before = accountStates(stored, today)
  const all = steps.reduce<readonly CardBill[]>(
    (bills, step) =>
      bills.map((bill) => {
        const without =
          step.before === null ? bill : withEntryOnBill(bill, entryOf(step.before), -1, today)
        return step.after === null
          ? without
          : withEntryOnBill(without, entryOf(step.after), 1, today)
      }),
    billsIn(stored, before, today),
  )
  return statesAfter(before, steps, today).flatMap((state) => {
    const { account, balance } = state
    if (account.holder !== "me" || account.card === null) return []
    const own = all.filter(({ accountId }) => accountId === account.id)
    const left = new Map(
      openBills(own, -balance).map((bill) => [bill.statementDate, bill.left] as const),
    )
    const bills = own.map((bill) => ({ ...bill, left: left.get(bill.statementDate) ?? 0 }))
    return [{ ...state, account: { ...account, card: account.card }, bills }]
  })
}
