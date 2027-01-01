import { isKnown, type MoneySnapshot, safeToSpend, shortfallWhen } from "@/modules/timeline/domain"
import { type Paise, rupees } from "@/shared/money"
import { type DecisionRule, quietly } from "../card"
import { quietWindow } from "../quiet-window"

/** It has to grow by this much, or by a tenth of the cushion where that is more. */
const least = rupees(500)

/** What is missing of the cushion: the figure of safe to spend before it is held at nothing. */
export function shortOfCushion(snapshot: MoneySnapshot) {
  if (!isKnown(snapshot)) return null
  const { short, cushion } = safeToSpend(snapshot)
  if (short === null) return null
  const { name, until } = quietWindow(snapshot)
  return {
    ...{ short, cushion },
    quiet: { key: `cushion:${name}`, until, amount: short.amount },
  }
}

export const belowCushion = (
  { short, cushion }: { short: { amount: Paise }; cushion: Paise },
  write: (amount: Paise) => string,
): string => `${write(short.amount)} below the ${write(cushion)} that you keep`

/** What is planned takes from the cushion before payday. */
export const cushionShort: DecisionRule = {
  area: "money",
  find: ({ snapshot }, { today, write }) => {
    const found = shortOfCushion(snapshot)
    if (found === null) return []
    const { short, cushion, quiet } = found
    return [
      {
        key: quiet.key,
        due: short.date,
        title: `Short of your cushion ${shortfallWhen(short, today)}`,
        text: `What is planned leaves you ${belowCushion(found, write)}.`,
        yes: { label: "See the bills", opens: { sheet: "day", date: short.date } },
        no: { label: "Got it", does: quietly([quiet], "Quiet unless it grows") },
        missing: { amount: short.amount, step: Math.max(least, Math.ceil(cushion / 10)) },
        // The same money is missing there, and that question can be answered with a transfer.
        unless: "short:",
      },
    ]
  },
}
