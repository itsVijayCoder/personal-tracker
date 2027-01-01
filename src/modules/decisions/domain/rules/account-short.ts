import { accountsShort, onDay } from "@/modules/timeline/domain"
import { type DecisionRule, quietly } from "../card"
import { quietWindow } from "../quiet-window"
import { accountName } from "../words"
import { belowCushion, shortOfCushion } from "./short-of-cushion"

/** "Cash", or "Second bank and Cash" */
const listed = (names: readonly string[]): string =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`

/** One account cannot pay its own bills before payday, and the others have enough. */
export const accountShort: DecisionRule = {
  area: "money",
  find: ({ snapshot }, { today, write }) => {
    const { name: window, until } = quietWindow(snapshot)
    const below = shortOfCushion(snapshot)
    return accountsShort(snapshot).flatMap(({ accountId, date, amount, toMove, from }) => {
      const [first] = from
      if (first === undefined) return []
      const name = accountName(snapshot, accountId)
      const key = `short:${accountId}:${window}`
      const isNow = date === today
      const all = toMove > amount ? `, and ${write(toMove)} in all before payday` : ""
      const where = listed(from.map((one) => accountName(snapshot, one.accountId)))
      const text = [
        `${write(amount)} ${isNow ? "is" : "will be"} missing${all}.`,
        `You have it in ${where}.`,
        ...(below === null ? [] : [`All together you are ${belowCushion(below, write)}.`]),
      ]
      return [
        {
          ...{ key, due: date, text: text.join(" ") },
          title: `${name} ${isNow ? "is short today" : `runs short ${onDay(date, today)}`}`,
          yes: {
            label: "Move money",
            opens: {
              ...({ sheet: "move", fromId: first.accountId, toId: accountId } as const),
              amount: first.amount,
            },
          },
          no: {
            label: "Got it",
            // It said how far that is below the cushion as well.
            does: quietly(
              [{ key, until, amount: toMove }, ...(below === null ? [] : [below.quiet])],
              "Quiet unless it grows",
            ),
          },
          missing: { amount: toMove, step: 1 },
        },
      ]
    })
  },
}
