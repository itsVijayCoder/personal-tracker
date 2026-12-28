import { type Entry, lineOf, type NamedLists } from "@/modules/money/domain"
import { type Home, withAdded, withSpent } from "@/modules/timeline/domain"
import { type Asked, withPaid } from "./offers"

export interface HomeChange extends Pick<Asked, "match" | "paysBill"> {
  /** As it was stored, or null for one that is new. */
  before: Entry | null
  /** Null when it is deleted. */
  after: Entry | null
}

/** Home as it will be once an entry is stored, so that it says so before the server has answered. */
export function homeAfter(
  { snapshot, addedToday, glance, ...home }: Home,
  { before, after, match, paysBill }: HomeChange,
  lists: NamedLists,
): Home {
  const { today } = snapshot
  const id = after?.id ?? before?.id ?? ""
  const isShown = before === null || addedToday.some((one) => one.id === id)
  const lineNow = after && lineOf(after, lists)
  const row = after &&
    lineNow && {
      ...{ id, area: "money" as const, title: lineNow.title, tone: lineNow.tone },
      amount: after.amount,
    }
  const { days } = glance.money
  const without = before === null ? days : withSpent(days, before, { sign: -1, today })
  const paid = after && { ...after, itemId: match?.id ?? after.itemId }
  return {
    ...home,
    snapshot: withPaid(snapshot, { entry: after, before, match, paysBill }),
    // One of another day stays out of what was added today when it is changed.
    addedToday: isShown ? withAdded(addedToday, { id, row }) : addedToday,
    glance: {
      ...glance,
      money: { days: paid ? withSpent(without, paid, { sign: 1, today }) : without },
    },
  }
}
