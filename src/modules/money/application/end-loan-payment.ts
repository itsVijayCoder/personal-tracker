import { clearedLoans, debtOf, nextToPay } from "@/modules/timeline/domain"
import { movedVersion } from "@/shared/commit"
import { AppError } from "@/shared/errors"
import type { UseCase } from "@/shared/use-case"
import { amountLimits, type EndLoanPaymentInput, type EntrySaved } from "../domain"
import { factsOf } from "./facts"
import { endPayment, ofLoan, paymentsOf, termsIn, withTerms } from "./loan-payment"
import type { MoneyPorts } from "./ports"
import { nothingStored, storeMoney } from "./store"

/**
 * The payment of a loan that is paid off ends, and what it was goes to the loan that comes next where
 * somebody said so. Both are one change, so one Undo brings both back.
 */
export const makeEndLoanPayment =
  ({ money, commit }: MoneyPorts): UseCase<EndLoanPaymentInput, EntrySaved> =>
  async ({ loanId, amount, to, fromGoals: from }, context) => {
    const { today } = context
    const stored = await money.lists(today)
    const facts = factsOf(stored, today)
    const own = paymentsOf(stored, loanId)
    const active = own.filter(({ status }) => status === "active")
    const [next, ...earlier] = to === null ? [] : paymentsOf(stored, to.loanId)
    // The same request again, as its answer was lost.
    const isDone =
      active.length === 0 &&
      own[0]?.amount === amount &&
      (to === null || next?.amount === to.was + amount)
    if (isDone) return nothingStored(stored, [], today)

    const cleared = clearedLoans(facts).find(({ id }) => id === loanId)
    if (cleared?.amount !== amount) throw movedVersion()
    const ends = [
      ...ofLoan(stored, loanId),
      ...active.map((item) => endPayment(stored, item, today)),
    ]
    const about = { from, label: cleared.name }
    if (to === null) return storeMoney({ commit }, stored, { changes: ends, ...about }, context)

    const first = nextToPay(debtOf(facts))
    const isAsShown =
      first?.id === to.loanId && first.payerId === to.payerId && first.state?.payment === to.was
    if (!isAsShown || next === undefined) throw movedVersion()
    const terms = { ...termsIn(next), amount: to.was + amount }
    if (terms.amount > amountLimits.most) {
      throw new AppError("rule", "Together they are more than one payment can be.")
    }
    const more = [
      ...ofLoan(stored, to.loanId),
      ...withTerms(stored, [next, ...earlier], terms, today),
    ]
    return storeMoney({ commit }, stored, { changes: [...ends, ...more], ...about }, context)
  }
