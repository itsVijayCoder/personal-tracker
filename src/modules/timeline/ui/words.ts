import type { Repeating } from "../domain"

/** What is said about a date that only a person can settle, and how they say that it is done. */
export const dueWords = {
  out: { waits: "Not paid yet", yes: "It is paid" },
  in: { waits: "Not in yet", yes: "It came in" },
  move: { waits: "Not moved yet", yes: "It is done" },
} as const

export const waitsText = ({ next: { item } }: Repeating): string => dueWords[item.entryKind].waits

/** "once", or "3 times". */
export const timesText = (count: number): string =>
  count === 1 ? "once" : `${String(count)} times`
