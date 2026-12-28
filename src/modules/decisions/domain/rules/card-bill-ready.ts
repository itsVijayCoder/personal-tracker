import { cardBills, moneyContracts } from "@/modules/money/domain"
import { act, type DecisionRule } from "../card"
import { accountName, when } from "../words"

/** The day after the statement day of a card, until its bill was compared with the real one. */
export const cardBillReady: DecisionRule = {
  area: "money",
  find: ({ snapshot }, { today, write }) => {
    const { accounts, cards } = snapshot
    const closed = new Set(accounts.flatMap((one) => (one.closed ? [one.account.id] : [])))
    return cards.flatMap((facts) => {
      const { accountId: cardId, looks } = facts
      if (closed.has(cardId)) return []
      const bill = cardBills(facts, today).at(-1)
      if (bill === undefined || bill.amount <= 0) return []
      const { statementDate, dueDate: due, amount } = bill
      if (looks.some(({ ofStatement, date }) => ofStatement && date === statementDate)) return []
      const name = accountName(snapshot, cardId)
      return [
        {
          key: `statement:${cardId}:${statementDate}`,
          due,
          title: `${name} bill is ready`,
          text: `${write(amount)}, due ${when(due, today)}. Does your statement say the same?`,
          yes: {
            label: "It matches",
            does: act(
              moneyContracts.confirmStatement,
              { accountId: cardId, statementDate, amount, nextBill: [], onlyFirst: true },
              `${name} bill confirmed`,
            ),
          },
          no: {
            label: "Enter the amount",
            opens: { sheet: "statement", cardId, statementDate, amount },
          },
        },
      ]
    })
  },
}
