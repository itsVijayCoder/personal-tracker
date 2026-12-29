import {
  afterCheck,
  type CheckRow,
  momentIn,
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
  /** By row: whether it has happened, and whether its other account had it already. */
  happened: Readonly<Partial<Record<string, boolean>>>
  before: Readonly<Partial<Record<string, boolean>>>
  /** "Did you take out ₹800 in cash?", with what was asked. */
  withdrawal: ({ yes: boolean } & Withdrawal) | null
}
type Withdrawal = NonNullable<CheckInput["missedWithdrawal"]>

export const startCheck = (id: string): CheckDraft => ({
  ...{ id, figure: "", happened: {}, before: {}, withdrawal: null },
})

interface AskedRow extends Pick<CheckRow, "of" | "name" | "due" | "amount"> {
  /** Of this row as it is shown, so that an answer is never taken for one about another payment. */
  key: string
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
  offered: ({ name: string; answer: boolean | null; mustAnswer: boolean } & Withdrawal) | null
  /** What can be sent, once nothing is open. */
  input: CheckInput | null
}

interface About {
  accountId: string
  /** What is typed is then what is owed. */
  owes: boolean
}

const keyOf = ({ key, change, otherId }: CheckRow) => `${key} ${change} ${otherId ?? "none"}`

/** What the sheet shows for what was typed and answered so far, by the rule of the server. */
export function checkForm(
  snapshot: MoneySnapshot,
  { accountId, owes }: About,
  { id, figure, happened, before, withdrawal }: CheckDraft,
  clock: number,
): CheckForm {
  // The clock of this device can be behind the one that stored the last check.
  const now = momentIn(snapshot, clock)
  const known = withTimePassed(snapshot, now)
  const expected = known.accounts.find(({ account }) => account.id === accountId)?.balance ?? 0
  const typed = readAmount(figure)
  const amount = typed === null ? null : owes ? 0 - typed : typed
  const planned = rowsShown(plannedRows(known, { accountId, now, amount })).map((row) => {
    const answer = happened[keyOf(row)] ?? (row.mustAnswer ? null : row.happened)
    const isAsked = answer !== null && answer !== row.happened && row.asksAbout !== null
    return { row, answer, beforeOther: isAsked ? before[keyOf(row)] === true : null }
  })
  const form = {
    expected,
    rows: planned.map(({ row, answer, beforeOther }): AskedRow => {
      const { of, name, due, asksAbout } = row
      const key = keyOf(row)
      const other =
        beforeOther === null || asksAbout === null
          ? null
          : { name: asksAbout.name, before: beforeOther }
      return { key, of, name, due, amount: row.amount, comesIn: row.change > 0, answer, other }
    }),
    ...{ problem: null, gap: null, offered: null, input: null },
  }

  const rows = planned.flatMap(({ row, answer, beforeOther }) => {
    const { key, change, otherId, happened: was } = row
    return answer === null ? [] : [{ key, change, otherId, was, happened: answer, beforeOther }]
  })
  const read = checkInput.shape.amount.safeParse(amount)
  if (!read.success) return { ...form, problem: read.error.issues[0]?.message ?? null }
  if (rows.length < planned.length) return form

  const outcomeOf = (input: CheckInput) => afterCheck(snapshot, input, { now, idFor: (key) => key })
  const asked: CheckInput = {
    ...{ id, accountId, date: snapshot.today, amount: read.data, expected, rows },
    missedWithdrawal: null,
  }
  const first = outcomeOf(asked)
  if (typeof first === "string") return form
  if (first.withdrawal === null) return { ...form, gap: first.check.gap, input: asked }
  const { accountId: cash, amount: missing } = first.withdrawal
  // A yes was about one amount and one account. After another figure it is asked again.
  const isSame = withdrawal?.accountId === cash && withdrawal.amount === missing
  const mustAnswer = withdrawal?.yes === true && !isSame
  const answer = withdrawal === null || mustAnswer ? null : withdrawal.yes
  const offered = { ...first.withdrawal, answer, mustAnswer }
  if (mustAnswer) return { ...form, offered }
  if (answer !== true) return { ...form, gap: first.check.gap, offered, input: asked }
  const input = { ...asked, missedWithdrawal: { accountId: cash, amount: missing } }
  return { ...form, gap: 0, offered, input }
}
