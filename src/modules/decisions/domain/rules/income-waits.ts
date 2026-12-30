import {
  mustBeConfirmed,
  openOccurrences,
  sidesIn,
  timelineContracts,
} from "@/modules/timeline/domain"
import { type DateKey, daysBetween } from "@/shared/date"
import { act, type DecisionRule } from "../card"
import { notYet } from "../not-yet"
import { accountName, when } from "../words"

/** From then on it may never come. */
const lateDays = 7

/** Money that should have come in. It is never taken as arrived until somebody says so. */
export const incomeWaits: DecisionRule = {
  area: "money",
  find: ({ snapshot }, { today, write }) => {
    const sides = sidesIn(snapshot)
    const { accounts } = snapshot
    /** As expected. If the account was checked since, it was not in then, and came later. */
    const dayFor = (into: string, due: DateKey) => {
      const check = accounts.find(({ account }) => account.id === into)?.check
      return check && check.date > due ? today : due
    }
    return snapshot.items
      .filter(({ item }) => item.since === null && mustBeConfirmed(item, sides))
      .flatMap((state) =>
        openOccurrences(state, today, today).map(({ due }) => ({ ...state, due })),
      )
      .map(({ item, due }) => {
        const { id: itemId, name, amount, accountId, toAccountId } = item
        const key = `income:${itemId}:${due}`
        const into = toAccountId ?? accountId
        const date = dayFor(into, due)
        const isLate = daysBetween(due, today) >= lateDays
        return {
          key,
          due,
          title: `${name} ${due === today ? "is" : "was"} due ${when(due, today)}`,
          text: `${write(amount)} into ${accountName(snapshot, into)}. It counts once you say that it arrived.`,
          yes: { label: "It arrived", opens: { sheet: "settle", item, due, date, amount } },
          no: isLate
            ? {
                label: "Skip this one",
                does: act(
                  timelineContracts.settle,
                  { itemId, date: due, result: "skipped" },
                  `${name} skipped`,
                ),
              }
            : notYet(key, 1, today),
        }
      })
  },
}
