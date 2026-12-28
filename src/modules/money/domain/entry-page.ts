import * as z from "zod"
import { type DateKey, dateKey } from "@/shared/date"
import { id } from "@/shared/id"
import type { Paise } from "@/shared/money"
import type { Entry, SeenEntry } from "./entry"

/** How many entries come at a time. */
export const entriesAtOnce = 40

/** The place of an entry in the list, which starts with the latest day and what was typed last. */
export type EntryPlace = Pick<Entry, "date" | "enteredAt" | "id">

export const placeText = ({ date, enteredAt, id: own }: EntryPlace): string =>
  `${date}/${String(enteredAt)}/${own}`

const place = z.string().transform((text, context): EntryPlace => {
  const [date, enteredAt, own] = text.split("/")
  const read = z.object({ date: dateKey, enteredAt: z.coerce.number().int(), id })
  const found = read.safeParse({ date, enteredAt, id: own })
  if (found.success) return found.data
  context.addIssue("This is no place in the list.")
  return z.NEVER
})

export const kindFilters = ["all", "out", "in", "move"] as const
/** Which entries: every one, those of a kind, or those of one account, by its id. */
export type EntryFilter = (typeof kindFilters)[number] | (string & {})

export const entriesInput = z.object({
  show: z.union([z.enum(kindFilters), id]).default("all"),
  search: z.string().max(120).default(""),
  /** While amounts are hidden, finding one would give it away. */
  amounts: z.enum(["shown", "hidden"]).default("shown"),
  /** Those of one day only. */
  on: dateKey.optional(),
  /** Those of a category, and of the smaller ones inside it. */
  category: id.optional(),
  /** Those that count on one of these days: a salary on the day it was due. */
  from: dateKey.optional(),
  to: dateKey.optional(),
  /** The last entry that is there already. */
  after: place.optional(),
})
export type EntriesInput = z.infer<typeof entriesInput>

export interface EntriesPage {
  /** The day it is, by the clock that also says which entries may be added. */
  today: DateKey
  entries: readonly SeenEntry[]
  /** What to ask for the next ones with. Null after the oldest. */
  next: string | null
  /** Everything that a search finds, with its first entries. Null without a search. */
  found: { entries: number; spent: Paise } | null
}

/** Income holds refunds too, as money came in either way. */
export const isShown = (entry: Entry, show: EntryFilter): boolean =>
  show === "all" ||
  entry.kind === show ||
  (show === "in" && entry.kind === "back") ||
  entry.accountId === show ||
  entry.toAccountId === show

type Sum = Pick<Entry, "kind" | "amount">

/** What an entry adds to spending. A refund lowers it, and a transfer is not spent. */
export const spentOf = ({ kind, amount }: Sum): Paise =>
  kind === "out" ? amount : kind === "back" ? -amount : 0

/** What it adds to its category, where income is what came in. */
export const addsToCategory = (entry: Sum): Paise =>
  entry.kind === "in" ? entry.amount : spentOf(entry)

/** Expenses less what came back. */
export const spentIn = (entries: readonly Sum[]): Paise =>
  entries.reduce((sum, entry) => sum + spentOf(entry), 0)

export interface EntryDay {
  date: DateKey
  entries: readonly SeenEntry[]
  /** Null while some of its entries may still be missing. */
  sums: { spent: Paise; cameIn: Paise } | null
}

/** The days of a list that is loaded from its start, down to its end or not. */
export function daysOf(entries: readonly SeenEntry[], isToTheEnd: boolean): readonly EntryDay[] {
  // One that was moved to an older day in the meantime can come twice.
  const each = [...new Map(entries.map((entry) => [entry.id, entry])).values()]
  const days = [...Map.groupBy(each, ({ date }) => date)]
  return days.map(([date, own], at) => ({
    date,
    entries: own,
    sums:
      at === days.length - 1 && !isToTheEnd
        ? null
        : {
            spent: spentIn(own),
            cameIn: own.reduce((sum, { kind, amount }) => sum + (kind === "in" ? amount : 0), 0),
          },
  }))
}
