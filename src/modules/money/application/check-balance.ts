import { afterCheck, type CheckProblem } from "@/modules/timeline/domain"
import { AppError } from "@/shared/errors"
import { newId } from "@/shared/id"
import type { UseCase } from "@/shared/use-case"
import type { BillInput, CheckInput, EntrySaved } from "../domain"
import { changesOf } from "./acts"
import { factsOf } from "./facts"
import type { MoneyPorts } from "./ports"
import { newRow } from "./rows"
import { nothingStored, storeMoney } from "./store"

const words = {
  changed: "Something has changed since this was opened. Look at it again.",
  unanswered: "There is more to answer now. Look at it again.",
} satisfies Record<CheckProblem, string>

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
    return storeMoney(
      { commit },
      stored,
      {
        changes: [
          ...changesOf(stored, acts, context),
          { op: "insert", table: "balanceChecks", row: { ...newRow(input.id), ...check } },
        ],
        reopens: acts.flatMap((act): BillInput[] =>
          act.do === "reopen-bill"
            ? [{ cardId: act.cardId, statementDate: act.statementDate }]
            : [],
        ),
        label: account.name,
        isSettled: true,
        from: input.fromGoals,
      },
      context,
    )
  }
