import type { MoneyLists } from "@/modules/money/domain"
import type { Draft, DraftAction } from "../../domain"

/** What every part of the money form works with. */
export interface PartProps {
  draft: Draft
  lists: MoneyLists
  change: (action: DraftAction) => void
}
