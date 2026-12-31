import {
  afterCheck,
  type CheckAct,
  type CheckProblem,
  type Settlement,
} from "@/modules/timeline/domain"
import type { Change } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import { newId } from "@/shared/id"
import { invariant } from "@/shared/invariant"
import type { Context, UseCase } from "@/shared/use-case"
import type { BillInput, CheckInput, EntrySaved } from "../domain"
import { entryChange } from "./after"
import { asRow } from "./cards"
import { factsOf } from "./facts"
import type { MoneyPorts, MoneyRows, StoredLists } from "./ports"
import { newRow } from "./rows"
import { settlementChange } from "./settlements"
import { nothingStored, storeMoney } from "./store"

const words = {
  changed: "Something has changed since this was opened. Look at it again.",
  unanswered: "There is more to answer now. Look at it again.",
} satisfies Record<CheckProblem, string>

/** What one date of an item becomes, with what was known of it. */
function settled(
  stored: StoredLists,
  {
    itemId,
    date,
    result,
    paidBy = null,
  }: Pick<Settlement, "itemId" | "date" | "result"> & { paidBy?: string | null },
  context: Context,
) {
  const item = stored.items.find(({ id }) => id === itemId)
  invariant(item !== undefined, "a date of an item that is not there")
  const before =
    stored.settlements.find((one) => one.itemId === itemId && one.date === date) ?? null
  const change = settlementChange(
    stored,
    item,
    before,
    { date, result, transactionId: paidBy },
    context,
  )
  return { before, change }
}

/** What is stored for one answer. What a bill becomes is said apart, as the store follows it. */
export function changesFor(
  stored: StoredLists,
  act: CheckAct,
  context: Context,
): Change<MoneyRows>[] {
  switch (act.do) {
    case "pay": {
      const { entry, settles } = act
      return [
        entryChange({ before: null, after: asRow(entry, null) }),
        ...(settles
          ? [settled(stored, { ...settles, result: "paid", paidBy: entry.id }, context).change]
          : []),
      ]
    }
    case "reopen-date": {
      const { before, change } = settled(stored, { ...act, result: "reopened" }, context)
      const assumed = stored.assumed.find(({ id }) => id === before?.transactionId)
      return [change, ...(assumed ? [entryChange({ before: assumed, after: null })] : [])]
    }
    case "skip-date":
      return [settled(stored, { ...act, result: "skipped" }, context).change]
    case "reopen-bill":
      return []
    case "keep": {
      const before = stored.cardEntries.find(({ id }) => id === act.entry.id) ?? null
      const entry = before === null ? { ...act.entry, id: newId() } : act.entry
      return [entryChange({ before, after: asRow(entry, before) })]
    }
  }
}

/**
 * Takes the real figure of an account, with what somebody said about everything planned that it may
 * not agree with. All of it is one change. The rows are worked out again here, and when the screen
 * showed something else, or something has to be answered that it did not show, nothing is stored.
 */
export const makeCheckBalance =
  ({ money, commit }: MoneyPorts): UseCase<CheckInput, EntrySaved> =>
  async (input, context) => {
    const { today, now } = context
    const stored = await money.lists(today)
    // The same request again, as the answer to the first one was lost.
    if (stored.checks.some(({ id }) => id === input.id)) {
      return nothingStored(stored, [input.accountId], today)
    }
    const account = stored.accounts.find(({ id }) => id === input.accountId)
    if (account?.holder !== "me") {
      throw new AppError("not_found", "This is not an account of yours.")
    }
    if (account.closedAt !== null) throw new AppError("rule", "This account is closed.")
    if (input.date !== today) throw new AppError("conflict", words.changed)

    const after = afterCheck(factsOf(stored, today), input, { now, idFor: () => newId() })
    if (typeof after === "string") throw new AppError("conflict", words[after])
    const { acts, check } = after
    const changes = acts.flatMap((act) => changesFor(stored, act, context))
    const isEntry = ({ table }: Change<MoneyRows>) => table === "transactions"
    return storeMoney(
      { commit },
      stored,
      {
        changes: [
          // One table after the other, as each change of table is a statement of its own.
          ...changes.filter(isEntry),
          ...changes.filter((change) => !isEntry(change)),
          { op: "insert", table: "balanceChecks", row: { ...newRow(input.id), ...check } },
        ],
        reopens: acts.flatMap((act): BillInput[] =>
          act.do === "reopen-bill"
            ? [{ cardId: act.cardId, statementDate: act.statementDate }]
            : [],
        ),
        label: account.name,
        from: input.fromGoals,
      },
      context,
    )
  }
