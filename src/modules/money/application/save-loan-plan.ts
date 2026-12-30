import { debtOf, nextToPay } from "@/modules/timeline/domain"
import { movedVersion } from "@/shared/commit"
import type { UseCase } from "@/shared/use-case"
import type { EntrySaved, SaveLoanPlanInput } from "../domain"
import { factsOf } from "./facts"
import { ofLoan, paymentsOf, termsIn, withTerms } from "./loan-payment"
import type { MoneyPorts } from "./ports"
import { nothingStored, storeMoney } from "./store"

/**
 * "Make this my plan": the loan that comes first is paid more each month, from its next payment on.
 * Which one that is, is worked out here and never taken from the screen.
 */
export const makeSaveLoanPlan =
  ({ money, commit }: MoneyPorts): UseCase<SaveLoanPlanInput, EntrySaved> =>
  async ({ loanId, was, now, payerId, from: startsOn, fromGoals: from }, context) => {
    const { today } = context
    const stored = await money.lists(today)
    const debt = debtOf(factsOf(stored, today))
    const known = debt.loans.find(({ id }) => id === loanId)
    // The same request again, as its answer was lost.
    if (known?.state?.payment === now) return nothingStored(stored, [], today)
    const first = nextToPay(debt)
    const [payment, ...earlier] = paymentsOf(stored, loanId)
    const isAsShown =
      first?.id === loanId &&
      first.payerId === payerId &&
      first.state?.payment === was &&
      first.state.nextPayment === startsOn
    if (!isAsShown || payment === undefined) throw movedVersion()
    const terms = { ...termsIn(payment), amount: now }
    const changes = [
      ...ofLoan(stored, loanId),
      ...withTerms(stored, [payment, ...earlier], terms, today),
    ]
    return storeMoney({ commit }, stored, { changes, from, label: first.name }, context)
  }
