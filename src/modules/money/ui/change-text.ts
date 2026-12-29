import type { Paise } from "@/shared/money"

interface Change {
  /** What there was at the start of a line. Undefined where the line has no other time than now. */
  from: Paise | undefined
  to: Paise
  /** "six months ago" */
  when: string
}

/** Which way a difference goes. Somebody who hides amounts tells nobody that either. */
export const moreOrLess = (change: Paise, hidden: boolean): string =>
  hidden ? "more or less" : change < 0 ? "less" : "more"

/** How much more or less there is than at the start of a line. */
export const changeText = (
  { from, to, when }: Change,
  { write, hidden }: { write: (amount: Paise) => string; hidden: boolean },
): string =>
  from === undefined
    ? "This grows month by month."
    : from === to && !hidden
      ? `The same as ${when}.`
      : `${write(Math.abs(to - from))} ${moreOrLess(to - from, hidden)} than ${when}.`
