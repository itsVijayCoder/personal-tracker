import {
  isFromPerson,
  leftOfPlans,
  openOccurrences,
  sidesIn,
  timelineContracts,
} from "@/modules/timeline/domain"
import { addDays, daysBetween } from "@/shared/date"
import { act, type DecisionRule } from "../card"
import { notYet } from "../not-yet"
import { accountName, when } from "../words"

/** How long the rest is left alone once a part was paid, or somebody said that nothing was. */
const quietDays = 3
/** From then on a friend may never pay. */
const lateDays = 7

/** What was planned to pay somebody back, from its day on. Time never says that it was paid. */
export const planWaits: DecisionRule = {
  area: "money",
  find: ({ snapshot, putOff }, { today, write }) => {
    const { items, accounts, details } = snapshot
    const sides = sidesIn(snapshot)
    const paid = leftOfPlans(snapshot)
    return items
      .filter(({ item }) => item.since !== null)
      .flatMap((state) =>
        openOccurrences(state, today, today).map(({ due }) => ({ item: state.item, due })),
      )
      .flatMap(({ item, due }) => {
        const { id, name, amount, accountId, toAccountId } = item
        const last = paid.get(id)?.lastPaid ?? null
        const isPart = last !== null && last >= due
        if (isPart && addDays(last, quietDays) > today) return []
        const isIn = isFromPerson(item, sides)
        const [own, side] = isIn
          ? [toAccountId, `from:${accountId}`]
          : [accountId, `to:${String(toAccountId)}`]
        // Whoever said "Not yet" of one person said nothing of another.
        const key = `plan:${id}:${side}:${due}`
        // What was not there yet when somebody looked, or said so, moved after that.
        const check = accounts.find(({ account }) => account.id === own)?.check
        const wasAsked = isPart || putOff.some((one) => one.key === key)
        const date = wasAsked || (check !== undefined && check.date > due) ? today : due
        const version = details[id]?.version
        const isLate = isIn && daysBetween(due, today) >= lateDays && version !== undefined
        const where = accountName(snapshot, own)
        return [
          {
            ...{ key, due },
            title: `${name} ${due === today ? "is" : "was"} due ${when(due, today)}`,
            text: isIn
              ? `${write(amount)} into ${where}. It counts once you say that it arrived.`
              : `${write(amount)} from ${where}. It is kept aside until it has gone out.`,
            yes: {
              label: isIn ? "It arrived" : "It has gone out",
              opens: { sheet: "pay-back", item, date },
            },
            no: isLate
              ? {
                  label: "Skip this one",
                  does: act(timelineContracts.endItem, { id, version }, `${name} skipped`),
                }
              : notYet(key, quietDays, today),
          },
        ]
      })
  },
}
