import type { DateKey } from "@/shared/date"
import type { UseCase } from "@/shared/use-case"
import { personCalled, type PersonInput } from "../domain"
import { toLists } from "./listed"
import type { MoneyPorts } from "./ports"
import { lastOf, named, newRow, refuseProblems } from "./rows"

/** Nothing was open with somebody new, so everything ever entered with them counts. */
const beforeAnything: DateKey = "0001-01-01"

/** Adds somebody to lend to or borrow from. The same request twice adds them once. */
export const makeSavePerson =
  ({ money, commit }: MoneyPorts): UseCase<PersonInput, { changeId: string | null }> =>
  async (input, context) => {
    const stored = await money.lists(context.today)
    if (stored.accounts.some(({ id }) => id === input.id)) return { changeId: null }
    if (personCalled(input.name, toLists(stored, context.today)) !== undefined) {
      refuseProblems({ name: "You already have somebody with that name." })
    }
    const nothing = { amount: 0, gap: 0, date: beforeAnything, checkedAt: 0, ofStatement: false }
    return commit.commit(
      [
        {
          op: "insert",
          table: "accounts",
          row: {
            ...newRow(input.id),
            ...named(input.name),
            position: lastOf(stored.accounts),
            holder: "person",
            typeId: null,
            behaviour: null,
            colour: "steel",
            counts: false,
            closedAt: null,
            statementDay: null,
            dueDay: null,
            limit: null,
            paidFromId: null,
          },
        },
        {
          op: "insert",
          table: "balanceChecks",
          row: { ...newRow(), accountId: input.id, ...nothing },
        },
      ],
      { label: input.name, undo: true },
      context,
    )
  }
