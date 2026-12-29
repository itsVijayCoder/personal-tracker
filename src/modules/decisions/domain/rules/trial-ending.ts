import { everyText, onDay } from "@/modules/timeline/domain"
import type { DecisionRule } from "../card"
import {
  keepOrCancel,
  subscriptionsIn,
  tellThem,
  trialEnding,
  trialKey,
  unusedKey,
} from "../subscriptions"

/** Something that was free costs money in a few days. */
export const trialEnds: DecisionRule = {
  area: "money",
  find: ({ snapshot }, { today, write }) =>
    subscriptionsIn(snapshot).flatMap((one) => {
      const { item } = one
      const ends = trialEnding(one, today)
      if (ends === null) return []
      const key = trialKey(item.seriesId, ends)
      return [
        {
          ...{ key, due: ends },
          title: `The free trial of ${item.name} ends ${onDay(ends, today)}`,
          text: `Then it takes ${write(item.amount)} ${everyText(item.rule) ?? "once"}. ${tellThem}`,
          // Whoever keeps it now has answered whether it is used as well.
          ...keepOrCancel(one, [key, unusedKey(item.seriesId)], today),
        },
      ]
    }),
}
