import { amountLimits, moneyContracts } from "@/modules/money/domain"
import { clearedLoans, debtOf, nextToPay } from "@/modules/timeline/domain"
import { addDays } from "@/shared/date"
import { act, type DecisionRule, quietly } from "../card"
import { accountName } from "../words"

const quietDays = 90

/** A loan is paid off, and its payment goes on. It goes nowhere else before somebody says so. */
export const loanCleared: DecisionRule = {
  area: "money",
  find: ({ snapshot }, { today, write }) => {
    const other = nextToPay(debtOf(snapshot))
    return clearedLoans(snapshot).map(({ id: loanId, name, amount, next }) => {
      const key = `cleared:${loanId}`
      const about = { key, due: next, title: `Nothing is owed on ${name} any more` }
      const stop = {
        label: "Stop the payment",
        does: act(
          moneyContracts.endLoanPayment,
          { loanId, amount, to: null },
          `The payment of ${name} stopped`,
        ),
      }
      const was = other?.state?.payment
      if (
        other == null ||
        was === undefined ||
        other.payerId === null ||
        was + amount > amountLimits.most
      )
        return {
          ...about,
          text: `Its payment of ${write(amount)} a month has nothing left to pay.`,
          yes: stop,
          no: {
            label: "Got it",
            does: quietly(
              [{ key, until: addDays(today, quietDays), amount: null }],
              `Asks again in ${String(quietDays)} days`,
            ),
          },
        }
      const { payerId } = other
      const then = `${write(was + amount)} a month`
      return {
        ...about,
        text: `Its ${write(amount)} a month can go to ${other.name}. ${accountName(snapshot, payerId)} then pays ${then} for that one, and not ${write(was)}.`,
        yes: {
          label: "Move the payment",
          does: act(
            moneyContracts.endLoanPayment,
            { loanId, amount, to: { loanId: other.id, was, payerId } },
            `${other.name} gets ${then} from its next payment on`,
          ),
        },
        no: stop,
      }
    })
  },
}
