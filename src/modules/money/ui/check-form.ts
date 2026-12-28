import {
  afterCheck,
  type CheckRow,
  type MoneySnapshot,
  plannedRows,
  rowsShown,
  withTimePassed,
} from "@/modules/timeline/domain"
import { type Paise, readAmount } from "@/shared/money"
import { type CheckInput, checkInput } from "../domain"

/** A check of a balance as it is being filled in. What is not in it was not touched. */
export interface CheckDraft {
  /** Of the check, which stays the same for as long as the sheet is open. */
  id: string
  figure: string
  /** By the key of a row: whether it has happened, and whether its other account had it already. */
  happened: Readonly<Partial<Record<string, boolean>>>
  before: Readonly<Partial<Record<string, boolean>>>
  /** "Did you take out cash?" */
  withdrawal: boolean | null
}

export const startCheck = (id: string): CheckDraft => ({
  ...{ id, figure: "", happened: {}, before: {}, withdrawal: null },
})

interface AskedRow extends Pick<CheckRow, "key" | "of" | "name" | "due" | "amount"> {
  comesIn: boolean
  /** Null while somebody has to choose. */
  answer: boolean | null
  /** The other account, when "Was this before you checked?" is asked of it. */
  other: { name: string; before: boolean } | null
}

interface CheckForm {
  /** What the app thought until now. */
  expected: Paise
  rows: readonly AskedRow[]
  /** What the figure is wrong about as a figure. */
  problem: string | null
  /** What nobody could explain, once everything is answered. Above zero for more than expected. */
  gap: Paise | null
  /** Cash that may have been taken out. */
  offered: { name: string; amount: Paise } | null
  /** What can be sent, once nothing is open. */
  input: CheckInput | null
}

interface About {
  accountId: string
  /** What is typed is then what is owed. */
  owes: boolean
}

/** What the sheet shows for what was typed and answered so far, by the rule of the server. */
export function checkForm(
  snapshot: MoneySnapshot,
  { accountId, owes }: About,
  { id, figure, happened, before, withdrawal }: CheckDraft,
  now: number,
): CheckForm {
  const known = withTimePassed(snapshot, now)
  const expected = known.accounts.find(({ account }) => account.id === accountId)?.balance ?? 0
  const typed = readAmount(figure)
  const amount = typed === null ? null : owes ? 0 - typed : typed
  const planned = rowsShown(plannedRows(known, { accountId, now, amount })).map((row) => {
    const answer = happened[row.key] ?? (row.mustAnswer ? null : row.happened)
    const isAsked = answer !== null && answer !== row.happened && row.asksAbout !== null
    return { row, answer, beforeOther: isAsked ? before[row.key] === true : null }
  })
  const form = {
    expected,
    rows: planned.map(({ row, answer, beforeOther }): AskedRow => {
      const { key, of, name, due, asksAbout } = row
      const other =
        beforeOther === null || asksAbout === null
          ? null
          : { name: asksAbout.name, before: beforeOther }
      return { key, of, name, due, amount: row.amount, comesIn: row.change > 0, answer, other }
    }),
    ...{ problem: null, gap: null, offered: null, input: null },
  }

  const rows = planned.flatMap(({ row: { key, amount, happened: was }, answer, beforeOther }) =>
    answer === null ? [] : [{ key, amount, was, happened: answer, beforeOther }],
  )
  const read = checkInput.shape.amount.safeParse(amount)
  if (!read.success) return { ...form, problem: read.error.issues[0]?.message ?? null }
  if (rows.length < planned.length) return form

  const outcomeOf = (input: CheckInput) => afterCheck(snapshot, input, { now, idFor: (key) => key })
  const asked: CheckInput = {
    ...{ id, accountId, date: snapshot.today, amount: read.data, rows, missedWithdrawal: null },
  }
  const first = outcomeOf(asked)
  if (typeof first === "string") return form
  const { withdrawal: offered, check } = first
  if (offered === null || withdrawal !== true) {
    return { ...form, gap: check.gap, offered, input: asked }
  }
  const { accountId: cash, amount: missing } = offered
  const input = { ...asked, missedWithdrawal: { accountId: cash, amount: missing } }
  return { ...form, gap: 0, offered, input }
}
