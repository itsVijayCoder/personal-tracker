import type { Paise } from "@/shared/money"

interface Change {
  /** What there was at the start of a line. Undefined where the line has no other time than now. */
  from: Paise | undefined
  to: Paise
  /** "six months ago" */
  when: string
}

/** How much more or less there is than at the start of a line. */
export const changeText = ({ from, to, when }: Change, write: (amount: Paise) => string): string =>
  from === undefined
    ? "This grows month by month."
    : from === to
      ? `The same as ${when}.`
      : `${write(Math.abs(to - from))} ${to > from ? "more" : "less"} than ${when}.`
