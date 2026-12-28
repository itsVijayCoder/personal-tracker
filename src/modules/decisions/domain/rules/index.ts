import type { DecisionRule } from "../card"
import { billWaits } from "./bill-waits"
import { cardBillReady } from "./card-bill-ready"
import { incomeWaits } from "./income-waits"

/** Every kind of card. A new one is its file and a line here. */
export const rules: readonly DecisionRule[] = [incomeWaits, cardBillReady, billWaits]
