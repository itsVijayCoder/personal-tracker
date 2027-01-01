import { cardBills } from "@/modules/money/domain"
import {
  amountDue,
  answersKept,
  type Item,
  mustBeConfirmed,
  openOccurrences,
  sidesIn,
  waitKey,
} from "@/modules/timeline/domain"
import { addDays, type DateKey } from "@/shared/date"
import type { DecisionRule } from "../card"
import { notYet } from "../not-yet"
import { accountName, when } from "../words"

/** How long a bill is left alone after somebody said that it has not gone out yet. */
const quietDays = 3

const keyOf = (id: string, date: DateKey) => `waits:${id}:${date}`

/** A bill that is over its day and that time does not settle, as somebody said it is not paid. */
export const billWaits: DecisionRule = {
  area: "money",
  find: ({ snapshot, putOff }, { today, write }) => {
    const { accounts, items, cards, waitsSince } = snapshot
    const sides = sidesIn(snapshot)
    /** It counts from the answer. One that was only just given is not here yet. */
    const isTime = (id: string, date: DateKey, due: DateKey) => {
      const said = waitsSince[waitKey(id, date)]
      const since = said === undefined ? today : (said ?? due)
      return addDays(due > since ? due : since, quietDays) <= today
    }
    /** The app opened it by itself, as it cannot tell which bill it pays. Nobody was asked yet. */
    const isNew = ({ id, toAccountId }: Item, due: DateKey) =>
      waitsSince[waitKey(id, due)] === null &&
      cards.some(({ accountId }) => accountId === toAccountId)
    /**
     * Whether somebody saw since its day that it had not gone out: they said "Not yet", or looked at
     * one of its accounts. One that they had found there would be entered already. What was said
     * about an older one may be forgotten by now.
     */
    const wasSeen = ({ id, accountId, toAccountId }: Item, due: DateKey) =>
      due < addDays(today, -answersKept) ||
      putOff.some(({ key }) => key === keyOf(id, due)) ||
      accounts.some(({ account, check }) => {
        return (account.id === accountId || account.id === toAccountId) && check.date >= due
      })
    const ofItems = items
      .filter(({ item }) => item.since === null && !mustBeConfirmed(item, sides))
      .flatMap((state) => {
        const { id: itemId, name, accountId: fromId } = state.item
        return openOccurrences(state, today, today)
          .filter(({ due, reopened }) => {
            return reopened && (isNew(state.item, due) || isTime(itemId, due, due))
          })
          .flatMap(({ due }) => {
            const amount = amountDue(snapshot, { itemId, due })
            // Nothing is owed any more on the loan that it paid.
            if (amount === null) return []
            // If it was still there when somebody looked, it went out after that. If nobody has
            // looked, it is taken to have gone out on its day, before the app took the whole bill.
            const date = isNew(state.item, due) && !wasSeen(state.item, due) ? due : today
            const opens = { sheet: "settle", item: state.item, due, date, amount } as const
            return [{ id: itemId, date: due, due, name, amount, fromId, opens }]
          })
      })
    const ofCards = cards.flatMap((facts) => {
      const { accountId: cardId } = facts
      return cardBills(facts, today)
        .filter(({ left, dueDate, statementDate, reopened }) => {
          // After a part payment nobody was asked, so the rest waits since the day it was due.
          const isOver = reopened
            ? isTime(cardId, statementDate, dueDate)
            : addDays(dueDate, quietDays) <= today
          return left > 0 && isOver
        })
        .map(({ statementDate, dueDate, left, paidFromId }) => ({
          ...{ id: cardId, date: statementDate, due: dueDate, amount: left, fromId: paidFromId },
          name: `${accountName(snapshot, cardId)} bill`,
          opens: { sheet: "pay-bill" as const, cardId, paidFromId, statementDate },
        }))
    })
    return [...ofItems, ...ofCards].map(({ id, date, due, name, amount, fromId, opens }) => {
      const key = keyOf(id, date)
      return {
        ...{ key, due },
        title: `${name} is still waiting`,
        text: `${write(amount)} from ${accountName(snapshot, fromId)}, due ${when(due, today)}. It is kept aside until it has gone out.`,
        yes: { label: "It has gone out", opens },
        no: notYet(key, quietDays, today),
      }
    })
  },
}
