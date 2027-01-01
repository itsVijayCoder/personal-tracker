import type { DecisionRule } from "../card"
import { accountShort } from "./account-short"
import { billWaits } from "./bill-waits"
import { cardBillReady } from "./card-bill-ready"
import { incomeWaits } from "./income-waits"
import { littleUse } from "./little-used"
import { loanCleared } from "./loan-cleared"
import { cushionShort } from "./short-of-cushion"
import { planWaits } from "./plan-waits"
import { trialEnds } from "./trial-ending"

/** Every kind of card. A new one is its file and a line here. */
export const rules: readonly DecisionRule[] = [
  ...[incomeWaits, cardBillReady, billWaits, planWaits],
  ...[accountShort, cushionShort, trialEnds, littleUse, loanCleared],
]
