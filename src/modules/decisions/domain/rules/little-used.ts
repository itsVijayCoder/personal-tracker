import { costPerUse, onDay } from "@/modules/timeline/domain"
import type { DecisionRule } from "../card"
import {
  keepOrCancel,
  littleUsed,
  subscriptionsIn,
  tellThem,
  trialEnding,
  unusedKey,
} from "../subscriptions"

/** "Not used lately", or "Used 3 times lately" */
const usedText = (uses: number): string =>
  uses === 0 ? "Not used lately" : `Used ${uses === 1 ? "once" : `${String(uses)} times`} lately`

/** Something takes money soon that is hardly used. */
export const littleUse: DecisionRule = {
  area: "money",
  find: ({ snapshot }, { today, write }) =>
    subscriptionsIn(snapshot).flatMap((one) => {
      const { item, next } = one
      const uses = littleUsed(one, today)
      // Its trial asks the same.
      if (uses === null || trialEnding(one, today) !== null) return []
      const cost = costPerUse(item, uses)
      const each = cost === null ? "" : `, about ${write(cost)} each time`
      const key = unusedKey(item.seriesId)
      return [
        {
          ...{ key, due: next.due },
          title: `${item.name} takes ${write(next.item.amount)} ${onDay(next.due, today)}`,
          text: `${usedText(uses)}${each}. ${tellThem}`,
          ...keepOrCancel(one, [key], today),
        },
      ]
    }),
}
