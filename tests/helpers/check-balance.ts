import type { CheckInput } from "../../src/modules/money/domain"
import {
  afterCheck,
  type CheckRow,
  type MoneySnapshot,
  plannedRows,
  rowsShown,
  withTimePassed,
} from "../../src/modules/timeline/domain"
import { newId } from "../../src/shared/id"

const now = Number.MAX_SAFE_INTEGER

/** The rows that the sheet shows for a figure, in their order. */
export const rowsFor = (
  snapshot: MoneySnapshot,
  accountId: string,
  amount: number | null,
): readonly CheckRow[] =>
  rowsShown(plannedRows(withTimePassed(snapshot, now), { accountId, now, amount }))

/** What the sheet says that the app thinks. */
export const expectedOn = (snapshot: MoneySnapshot, accountId: string): number =>
  withTimePassed(snapshot, now).accounts.find(({ account }) => account.id === accountId)?.balance ??
  Number.NaN

export interface Said {
  /** By the name of the item or the card. What is not named stays as it was. */
  answers?: Partial<Record<string, boolean>>
  /** The rows whose other account had it already when that was checked. */
  heldByOther?: readonly string[]
  withdrawal?: boolean
}

/** What the sheet sends once somebody has typed a figure and said something about the rows. */
export function checkFor(
  snapshot: MoneySnapshot,
  { accountId, amount }: Pick<CheckInput, "accountId" | "amount">,
  { answers = {}, heldByOther = [], withdrawal = false }: Said = {},
): CheckInput {
  const rows = rowsFor(snapshot, accountId, amount).flatMap((row) => {
    const { key, name, change, otherId, happened: was, mustAnswer, asksAbout } = row
    const said = answers[name]
    // It cannot be saved then, so the server hears of what is missing.
    if (said === undefined && mustAnswer) return []
    const happened = said ?? was
    const isAsked = happened !== was && asksAbout !== null
    const beforeOther = isAsked ? heldByOther.includes(name) : null
    return [{ key, change, otherId, was, happened, beforeOther }]
  })
  const { today: date } = snapshot
  const expected = expectedOn(snapshot, accountId)
  const input: CheckInput = {
    ...{ id: newId(), accountId, date, amount, expected, rows, missedWithdrawal: null },
  }
  if (!withdrawal) return input
  const after = afterCheck(snapshot, input, { now, idFor: (key) => key })
  if (typeof after === "string" || after.withdrawal === null) throw new Error("nothing is offered")
  const { accountId: cash, amount: missing } = after.withdrawal
  return { ...input, missedWithdrawal: { accountId: cash, amount: missing } }
}
